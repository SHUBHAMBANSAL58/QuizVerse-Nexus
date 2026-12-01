import { Type } from '@google/genai';
import crypto from 'node:crypto';
import { validateAiDraftQuestion } from '../src/lib/assessmentEngine';
import { evaluateSafeArithmetic } from '../src/lib/psychometrics';
import { buildQuestionGenome } from '../src/lib/questionGenome';
import type {
  BloomCognitiveLevel,
  DifficultyLevel,
  QuestionGenomeMetadata,
  QuestionOption,
  QuestionType,
} from '../src/types/quiz';
import { executeAiTask, getGeminiClient } from './aiRouter';
import {
  evaluateTeachBackLocally,
  getTutoringPersonality,
  type TeachBackEvaluation,
  type TutoringPersonalityId,
} from '../src/lib/tutoringPersonas';

export { getGeminiClient };

export interface GeneratedDraftQuestion {
  id: string;
  type: QuestionType;
  title: string;
  description: string;
  options: QuestionOption[];
  correctAnswer: unknown;
  explanation: string;
  difficulty: DifficultyLevel;
  topic: string;
  subtopic: string;
  marks: number;
  learningObjective: string;
  cognitiveLevel: BloomCognitiveLevel;
  sourceOrigin: string;
  questionGenome: QuestionGenomeMetadata;
  aiSourceRef: string;
  validation: ReturnType<typeof validateAiDraftQuestion>;
}

export async function generateAiDraftQuestions(params: {
  topic: string;
  sourceText?: string;
  difficulty: DifficultyLevel;
  count: number;
  questionTypes: QuestionType[];
  existingTitles: string[];
  userId?: string;
}): Promise<{ drafts: GeneratedDraftQuestion[]; model: string }> {
  const clampedCount = Math.min(10, Math.max(1, params.count || 4));
  const allowedTypes = params.questionTypes.length > 0
    ? params.questionTypes
    : ['multiple_choice', 'multiple_select', 'true_false', 'short_answer'];

  const promptParts = [
    `Generate ${clampedCount} high-quality educational quiz questions on the topic: "${params.topic}".`,
    `Target difficulty: ${params.difficulty}.`,
    `Allowed question types: ${allowedTypes.join(', ')}.`,
    'Requirements:',
    '- Every question must have a clear, unambiguous stem and an accurate explanation.',
    '- For multiple_choice and true_false: provide 2-4 options with id ("a","b","c","d" or "true","false") and correctAnswer equal to the single matching option id.',
    '- For multiple_select: provide 4 options and correctAnswerArray with the matching option ids.',
    '- For short_answer or fill_blank: provide empty options array and correctAnswer as the concise expected answer string.',
    '- Never fabricate citations or external URLs. If source material is provided below, ground factual questions in it and cite the matching snippet in aiSourceRef; otherwise set aiSourceRef to "General domain knowledge (review required)".',
  ];

  if (params.sourceText && params.sourceText.trim().length > 0) {
    promptParts.push(`\n--- SOURCE MATERIAL ---\n${params.sourceText.slice(0, 12000)}\n--- END SOURCE MATERIAL ---`);
  }

  const { result: parsed, model } = await executeAiTask<Array<Record<string, unknown>>>({
    taskType: 'question_generation',
    userId: params.userId,
    agentId: 'question_generator',
    execute: async ({ ai, model: selectedModel }) => {
      const response = await ai.models.generateContent({
        model: selectedModel,
        contents: promptParts.join('\n'),
        config: {
          systemInstruction:
            'You are the Nexus AI Question Generator. Produce rigorous, factually accurate draft assessment questions in strict JSON matching the schema.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                type: { type: Type.STRING },
                title: { type: Type.STRING },
                description: { type: Type.STRING },
                options: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      text: { type: Type.STRING },
                    },
                  },
                },
                correctAnswer: { type: Type.STRING },
                correctAnswerArray: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                explanation: { type: Type.STRING },
                difficulty: { type: Type.STRING },
                topic: { type: Type.STRING },
                subtopic: { type: Type.STRING },
                marks: { type: Type.NUMBER },
                learningObjective: { type: Type.STRING },
                aiSourceRef: { type: Type.STRING },
              },
            },
          },
        },
      });

      const rawText = (response.text ?? '[]').trim();
      let items: Array<Record<string, unknown>> = [];
      try {
        const dec = JSON.parse(rawText);
        items = Array.isArray(dec) ? dec : [];
      } catch {
        throw new Error('AI returned malformed JSON output.');
      }
      return { result: items, rawResponse: response };
    },
  });

  const drafts: GeneratedDraftQuestion[] = parsed.map((item) => {
    const rawType = String(item.type || 'multiple_choice') as QuestionType;
    const type: QuestionType = allowedTypes.includes(rawType) ? rawType : 'multiple_choice';
    const options: QuestionOption[] = Array.isArray(item.options)
      ? item.options.map((o: Record<string, unknown>, idx: number) => ({
          id: String(o.id || String.fromCharCode(97 + idx)),
          text: String(o.text || '').trim(),
        }))
      : [];

    const correctAnswer =
      type === 'multiple_select' && Array.isArray(item.correctAnswerArray) && item.correctAnswerArray.length > 0
        ? item.correctAnswerArray.map(String)
        : String(item.correctAnswer ?? '');

    const diffRaw = String(item.difficulty || params.difficulty);
    const difficulty: DifficultyLevel =
      diffRaw === 'beginner' || diffRaw === 'intermediate' || diffRaw === 'advanced'
        ? diffRaw
        : params.difficulty;

    const draftObj = {
      id: `ai-${crypto.randomUUID()}`,
      type,
      title: String(item.title || '').trim(),
      description: String(item.description || '').trim(),
      options,
      correctAnswer,
      explanation: String(item.explanation || '').trim(),
      difficulty,
      topic: String(item.topic || params.topic).trim(),
      subtopic: String(item.subtopic || '').trim(),
      marks: Math.max(1, Math.min(10, Number(item.marks) || 2)),
      learningObjective: String(item.learningObjective || '').trim(),
      aiSourceRef: String(item.aiSourceRef || 'Review required before publishing').trim(),
    };

    const questionGenome = buildQuestionGenome({
      difficulty: draftObj.difficulty,
      cognitiveLevel: typeof item.cognitiveLevel === 'string' ? item.cognitiveLevel : undefined,
      learningObjective: draftObj.learningObjective,
      sourceOrigin: 'ai_question_generator',
      topic: draftObj.topic,
      isAiDraft: true,
    });

    const validation = validateAiDraftQuestion(draftObj, params.existingTitles);
    return {
      ...draftObj,
      cognitiveLevel: questionGenome.cognitiveLevel,
      sourceOrigin: questionGenome.sourceOrigin,
      questionGenome,
      validation,
    };
  });

  return { drafts, model };
}

const EXPLANATION_STYLE_INSTRUCTIONS: Record<string, string> = {
  beginner: 'Use accessible plain language assuming no prior background, breaking down each step gently.',
  simple: 'Be concise and clear in 2 short paragraphs focused on the core takeaway.',
  detailed: 'Provide a thorough step-by-step analytical breakdown covering why the correct answer holds and why distractors fail.',
  exam_prep: 'Focus on exam strategy, common traps/misconceptions, and quick verification heuristics.',
  technical: 'Use precise domain terminology, formal definitions, and rigorous technical reasoning.',
  example_based: 'Teach through a concrete, worked analogy or practical real-world example.',
};

export async function generateNexusMindExplanation(params: {
  questionTitle: string;
  explanation: string;
  userPrompt: string;
  studentAnswer?: string;
  correctAnswer?: string;
  style?: string;
  userId?: string;
}): Promise<{ reply: string; model: string; style: string; cacheHit?: boolean }> {
  const styleKey = params.style && EXPLANATION_STYLE_INSTRUCTIONS[params.style] ? params.style : 'detailed';
  const styleInstruction = EXPLANATION_STYLE_INSTRUCTIONS[styleKey];

  const contextLines = [
    `Question: ${params.questionTitle}`,
    params.explanation ? `Official Explanation: ${params.explanation}` : '',
    params.studentAnswer ? `Student's Response: ${params.studentAnswer}` : '',
    params.correctAnswer ? `Verified Answer Key: ${params.correctAnswer}` : '',
    `Requested Explanation Style: ${styleKey}`,
    `Student Follow-up Question: ${params.userPrompt}`,
  ]
    .filter(Boolean)
    .join('\n');

  const cacheKey = crypto
    .createHash('sha256')
    .update(`${params.questionTitle}|${params.userPrompt}|${params.studentAnswer || ''}|${styleKey}`)
    .digest('hex');

  const { result: reply, model, cacheHit } = await executeAiTask<string>({
    taskType: 'explanation',
    userId: params.userId,
    agentId: 'explanation_agent',
    cacheKey,
    execute: async ({ ai, model: selectedModel }) => {
      const response = await ai.models.generateContent({
        model: selectedModel,
        contents: contextLines,
        config: {
          systemInstruction:
            `You are Nexus Mind, an analytical study assistant. ${styleInstruction} Ground your response strictly in the provided question context, distinguish verified facts from general intuition, and do not invent external sources or citations.`,
        },
      });
      return {
        result: (response.text ?? 'Unable to generate explanation at this moment.').trim(),
        rawResponse: response,
      };
    },
  });

  return {
    reply,
    model,
    style: styleKey,
    cacheHit,
  };
}

export async function verifyQuestionDraftWithAi(params: {
  title: string;
  options: QuestionOption[];
  correctAnswer: unknown;
  topic?: string;
  userId?: string;
}): Promise<{
  verified: boolean;
  aiAgreement: string;
  deterministicMath: { expression: string; result: number } | null;
  notes: string;
  model: string;
  cacheHit?: boolean;
}> {
  let deterministicMath: { expression: string; result: number } | null = null;
  const exprMatch = params.title.match(/(\(?-?\d+(?:\.\d+)?(?:\s*[+\-*/]\s*\(?\s*-?\d+(?:\.\d+)?\s*\)?)+)/);
  if (exprMatch) {
    const res = evaluateSafeArithmetic(exprMatch[1]);
    if (res !== null) {
      deterministicMath = { expression: exprMatch[1].trim(), result: res };
    }
  }

  const prompt = [
    `Independently review this draft assessment item for factual accuracy, clarity, and answer-key alignment.`,
    `Topic: ${params.topic || 'General'}`,
    `Question: ${params.title}`,
    params.options.length > 0
      ? `Options:\n${params.options.map((o) => `- ${o.id}: ${o.text}`).join('\n')}`
      : 'No multiple-choice options.',
    `Author-supplied answer key: ${JSON.stringify(params.correctAnswer)}`,
    deterministicMath
      ? `Deterministic arithmetic check (${deterministicMath.expression}) evaluated to: ${deterministicMath.result}`
      : '',
    'Respond in strict JSON with fields: agreesWithKey (boolean), suggestedAnswer (string), reasoning (string).',
  ]
    .filter(Boolean)
    .join('\n');

  const cacheKey = crypto
    .createHash('sha256')
    .update(`${params.topic || ''}|${params.title}|${JSON.stringify(params.options)}|${JSON.stringify(params.correctAnswer)}`)
    .digest('hex');

  const { result: parsed, model, cacheHit } = await executeAiTask<{
    agreesWithKey?: boolean;
    suggestedAnswer?: string;
    reasoning?: string;
  }>({
    taskType: 'audit_verification',
    userId: params.userId,
    agentId: 'answer_verification_agent',
    cacheKey,
    execute: async ({ ai, model: selectedModel }) => {
      const response = await ai.models.generateContent({
        model: selectedModel,
        contents: prompt,
        config: {
          systemInstruction:
            'You are an independent assessment auditor. Check if the question stem is unambiguous and whether the author-supplied answer key matches factual truth. Never alter the author key silently; return an advisory audit only.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              agreesWithKey: { type: Type.BOOLEAN },
              suggestedAnswer: { type: Type.STRING },
              reasoning: { type: Type.STRING },
            },
          },
        },
      });
      let obj: { agreesWithKey?: boolean; suggestedAnswer?: string; reasoning?: string } = {};
      try {
        obj = JSON.parse((response.text ?? '{}').trim());
      } catch {
        obj = { agreesWithKey: false, suggestedAnswer: '', reasoning: 'Audit response could not be parsed cleanly.' };
      }
      return { result: obj, rawResponse: response };
    },
  });

  return {
    verified: Boolean(parsed.agreesWithKey),
    aiAgreement: parsed.agreesWithKey
      ? 'AI auditor agrees with supplied key'
      : `AI auditor flagged discrepancy (suggested: ${parsed.suggestedAnswer || 'review manually'})`,
    deterministicMath,
    notes: String(parsed.reasoning || 'Review complete.'),
    model,
    cacheHit,
  };
}

export interface StudyChatMessage {
  role: 'user' | 'model';
  text: string;
}

export interface GroundedSource {
  title: string;
  uri: string;
}

export async function chatWithNexusStudyBot(params: {
  messages: StudyChatMessage[];
  useWebSearch?: boolean;
  personality?: TutoringPersonalityId | string;
  userId?: string;
}): Promise<{ reply: string; model: string; sources: GroundedSource[]; grounded: boolean; personality: string }> {
  const cleanMessages = params.messages
    .map((m) => ({
      role: (m.role === 'model' ? 'model' : 'user') as 'user' | 'model',
      text: String(m.text || '').trim().slice(0, 6000),
    }))
    .filter((m) => m.text.length > 0)
    .slice(-20);

  if (cleanMessages.length === 0 || cleanMessages[cleanMessages.length - 1].role !== 'user') {
    throw new Error('Latest chat message must be from the user.');
  }

  const persona = getTutoringPersonality(params.personality);
  const systemInstruction = `You are Nexus Mind Study Companion inside QuizVerse Nexus (${persona.label} mode). ${persona.systemInstruction} Keep explanations accurate, structured, and free of unverified speculation.`;

  const { result, model } = await executeAiTask<{
    reply: string;
    sources: GroundedSource[];
    grounded: boolean;
  }>({
    taskType: 'study_chat',
    userId: params.userId,
    agentId: 'study_companion',
    execute: async ({ ai, model: selectedModel }) => {
      if (params.useWebSearch) {
        const response = await ai.models.generateContent({
          model: selectedModel,
          contents: cleanMessages.map((m) => ({
            role: m.role,
            parts: [{ text: m.text }],
          })),
          config: {
            systemInstruction,
            tools: [{ googleSearch: {} }],
          },
        });

        const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
        const seen = new Set<string>();
        const sources: GroundedSource[] = [];
        for (const chunk of chunks) {
          const uri = chunk.web?.uri;
          if (uri && !seen.has(uri)) {
            seen.add(uri);
            sources.push({
              title: chunk.web?.title || uri,
              uri,
            });
          }
        }

        return {
          result: {
            reply: (response.text ?? 'Unable to generate a grounded response right now.').trim(),
            sources,
            grounded: sources.length > 0,
          },
          rawResponse: response,
        };
      }

      const priorHistory = cleanMessages.slice(0, -1).map((m) => ({
        role: m.role,
        parts: [{ text: m.text }],
      }));
      const latestPrompt = cleanMessages[cleanMessages.length - 1].text;

      const chat = ai.chats.create({
        model: selectedModel,
        history: priorHistory,
        config: {
          systemInstruction,
        },
      });

      const response = await chat.sendMessage({ message: latestPrompt });
      return {
        result: {
          reply: (response.text ?? 'Unable to generate a response right now.').trim(),
          sources: [],
          grounded: false,
        },
        rawResponse: response,
      };
    },
  });

  return {
    reply: result.reply,
    model,
    sources: result.sources,
    grounded: result.grounded,
    personality: persona.id,
  };
}

export async function evaluateTeachBackExplanation(params: {
  topic: string;
  explanation: string;
  expectedConcepts?: string[];
  userId?: string;
}): Promise<TeachBackEvaluation & { model: string }> {
  const topic = String(params.topic || '').trim().slice(0, 120);
  const explanation = String(params.explanation || '').trim().slice(0, 4000);
  const expectedConcepts = (params.expectedConcepts || []).map((c) => String(c).trim()).filter(Boolean).slice(0, 10);

  try {
    const { result, model } = await executeAiTask<Omit<TeachBackEvaluation, 'evaluationSource' | 'notice'>>({
      taskType: 'council_agent',
      userId: params.userId,
      agentId: 'teach_back_evaluator',
      execute: async ({ ai, model: selectedModel }) => {
        const prompt = [
          `Evaluate a learner's Teach-Back explanation on the topic: "${topic}".`,
          expectedConcepts.length > 0
            ? `Target key concepts to check for coverage: ${expectedConcepts.join(', ')}.`
            : '',
          `Learner explanation:\n"""${explanation}"""`,
          'Return strict JSON with clarityScore (0-100 integer), conceptualAccuracyScore (0-100 integer), strengths (up to 4 strings), missingLinks (up to 4 strings), detectedMisconceptions (up to 4 strings), coachingFeedback (concise paragraph), and followUpQuestion (1 probing question).',
        ]
          .filter(Boolean)
          .join('\n\n');

        const response = await ai.models.generateContent({
          model: selectedModel,
          contents: prompt,
          config: {
            systemInstruction:
              'You are an Assessment Scientist evaluating a learner Teach-Back explanation (Feynman technique). Assess conceptual accuracy strictly and fairly, identify concrete missing causal links or misconceptions, and respond in valid JSON.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              required: [
                'topic',
                'clarityScore',
                'conceptualAccuracyScore',
                'strengths',
                'missingLinks',
                'detectedMisconceptions',
                'coachingFeedback',
                'followUpQuestion',
              ],
              properties: {
                topic: { type: Type.STRING },
                clarityScore: { type: Type.NUMBER },
                conceptualAccuracyScore: { type: Type.NUMBER },
                strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
                missingLinks: { type: Type.ARRAY, items: { type: Type.STRING } },
                detectedMisconceptions: { type: Type.ARRAY, items: { type: Type.STRING } },
                coachingFeedback: { type: Type.STRING },
                followUpQuestion: { type: Type.STRING },
              },
            },
          },
        });

        const parsed = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
        const localBaseline = evaluateTeachBackLocally({ topic, explanation, expectedConcepts });
        const parsedStrengths = Array.isArray(parsed.strengths) ? parsed.strengths.map(String).filter(Boolean).slice(0, 4) : [];
        const parsedMissing = Array.isArray(parsed.missingLinks) ? parsed.missingLinks.map(String).filter(Boolean).slice(0, 4) : [];
        const parsedMisconceptions = Array.isArray(parsed.detectedMisconceptions)
          ? parsed.detectedMisconceptions.map(String).filter(Boolean).slice(0, 4)
          : [];
        const clarityRaw = Number(parsed.clarityScore);
        const accuracyRaw = Number(parsed.conceptualAccuracyScore);

        return {
          result: {
            topic: String(parsed.topic || topic),
            clarityScore: Number.isFinite(clarityRaw) && clarityRaw > 0
              ? Math.max(0, Math.min(100, Math.round(clarityRaw)))
              : localBaseline.clarityScore,
            conceptualAccuracyScore: Number.isFinite(accuracyRaw) && accuracyRaw > 0
              ? Math.max(0, Math.min(100, Math.round(accuracyRaw)))
              : localBaseline.conceptualAccuracyScore,
            strengths: parsedStrengths.length > 0 ? parsedStrengths : localBaseline.strengths,
            missingLinks: parsedMissing.length > 0 || parsedStrengths.length > 0 ? parsedMissing : localBaseline.missingLinks,
            detectedMisconceptions: parsedMisconceptions,
            coachingFeedback: String(parsed.coachingFeedback || localBaseline.coachingFeedback),
            followUpQuestion: String(parsed.followUpQuestion || localBaseline.followUpQuestion),
          },
          rawResponse: response,
        };
      },
    });

    return {
      ...result,
      evaluationSource: 'gemini_live',
      notice: `Evaluated live using ${model}.`,
      model,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg === 'GEMINI_API_KEY_NOT_CONFIGURED') {
      const local = evaluateTeachBackLocally({ topic, explanation, expectedConcepts });
      return {
        ...local,
        model: 'local_structural_rubric',
      };
    }
    throw err;
  }
}

export async function transcribeStudyAudio(params: {
  audioBase64: string;
  mimeType: string;
  userId?: string;
}): Promise<{ transcript: string; model: string }> {
  const { result: transcript, model } = await executeAiTask<string>({
    taskType: 'audio_transcription',
    userId: params.userId,
    agentId: 'audio_transcriber',
    execute: async ({ ai, model: selectedModel }) => {
      const response = await ai.models.generateContent({
        model: selectedModel,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: params.mimeType,
                data: params.audioBase64,
              },
            },
            {
              text: 'Transcribe this educational audio recording accurately with clean punctuation and paragraph breaks, preserving technical terms.',
            },
          ],
        },
      });
      return {
        result: (response.text ?? '').trim(),
        rawResponse: response,
      };
    },
  });

  return { transcript, model };
}

export interface VisionVisualQuizComponent {
  id: string;
  type: 'image_based' | 'multiple_choice';
  title: string;
  visualCue: string;
  cognitiveLevel: string;
  options: QuestionOption[];
  correctAnswer: string;
  explanation: string;
  topic: string;
  difficulty: DifficultyLevel;
}

export interface VisionAnalysisResult {
  diagramType: 'chart' | 'technical_schematic' | 'scientific_illustration' | 'architecture_diagram' | 'other';
  summary: string;
  extractedElements: Array<{ label: string; role: string; observation: string }>;
  detectedConcepts: string[];
  confidenceLevel: 'high' | 'medium' | 'low';
  uncertaintyNotice: string;
  visualQuizComponents: VisionVisualQuizComponent[];
  suggestedQuestion: {
    title: string;
    options: QuestionOption[];
    correctAnswer: string;
    explanation: string;
    topic: string;
    difficulty: DifficultyLevel;
  } | null;
  model: string;
}

export async function analyzeEducationalImage(params: {
  imageBase64: string;
  mimeType: string;
  topicHint?: string;
  focusPrompt?: string;
  userId?: string;
}): Promise<VisionAnalysisResult> {
  const { result, model } = await executeAiTask<Omit<VisionAnalysisResult, 'model'>>({
    taskType: 'vision_analysis',
    userId: params.userId,
    agentId: 'nexus_vision_service',
    execute: async ({ ai, model: selectedModel }) => {
      const prompt = [
        'Perform real-time multimodal interpretation of this uploaded diagram, chart, scientific illustration, or technical schematic.',
        params.topicHint ? `Subject context: ${params.topicHint}` : '',
        params.focusPrompt ? `Learner / educator focus request: ${params.focusPrompt}` : '',
        'Return strict JSON with:',
        '- diagramType: one of "chart", "technical_schematic", "scientific_illustration", "architecture_diagram", "other".',
        '- summary: concise factual interpretation of the visual structure, relationships, or trends.',
        '- extractedElements: array of up to 6 key labels, axes, nodes, or components visible ({ label, role, observation }).',
        '- detectedConcepts: array of up to 5 academic/technical concepts directly depicted.',
        '- confidenceLevel: "high", "medium", or "low" based on image clarity and ambiguity.',
        '- uncertaintyNotice: explicit caveat noting anything blurry, truncated, or inferred beyond literal labels.',
        '- visualQuizComponents: array of 1-2 interactive visual quiz components grounded ONLY in clearly visible details (each with type "image_based" or "multiple_choice", title, visualCue explaining which diagram region to inspect, cognitiveLevel such as "understand" or "analyze", 4 options with id a..d and text, correctAnswer matching option id, explanation, topic, difficulty).',
      ]
        .filter(Boolean)
        .join('\n');

      const response = await ai.models.generateContent({
        model: selectedModel,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: params.mimeType,
                data: params.imageBase64,
              },
            },
            { text: prompt },
          ],
        },
        config: {
          systemInstruction:
            'You are Nexus Vision, a multimodal scientific and technical schematic analyzer. Ground every extracted component and visual quiz item strictly in observable image evidence, state explicit uncertainty when labels or scales are unclear, and return strict JSON.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              diagramType: { type: Type.STRING },
              summary: { type: Type.STRING },
              extractedElements: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    label: { type: Type.STRING },
                    role: { type: Type.STRING },
                    observation: { type: Type.STRING },
                  },
                },
              },
              detectedConcepts: { type: Type.ARRAY, items: { type: Type.STRING } },
              confidenceLevel: { type: Type.STRING },
              uncertaintyNotice: { type: Type.STRING },
              visualQuizComponents: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    type: { type: Type.STRING },
                    title: { type: Type.STRING },
                    visualCue: { type: Type.STRING },
                    cognitiveLevel: { type: Type.STRING },
                    options: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          id: { type: Type.STRING },
                          text: { type: Type.STRING },
                        },
                      },
                    },
                    correctAnswer: { type: Type.STRING },
                    explanation: { type: Type.STRING },
                    topic: { type: Type.STRING },
                    difficulty: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
      } catch {
        throw new Error('Nexus Vision returned malformed JSON output.');
      }

      const confRaw = String(parsed.confidenceLevel || 'medium').toLowerCase();
      const confidenceLevel: 'high' | 'medium' | 'low' =
        confRaw === 'high' || confRaw === 'low' ? confRaw : 'medium';

      const rawType = String(parsed.diagramType || 'other').toLowerCase();
      const diagramType: VisionAnalysisResult['diagramType'] =
        rawType === 'chart' ||
        rawType === 'technical_schematic' ||
        rawType === 'scientific_illustration' ||
        rawType === 'architecture_diagram'
          ? rawType
          : 'other';

      const extractedElements = Array.isArray(parsed.extractedElements)
        ? parsed.extractedElements
            .slice(0, 6)
            .map((el: Record<string, unknown>) => ({
              label: String(el.label || '').trim(),
              role: String(el.role || 'Component').trim(),
              observation: String(el.observation || '').trim(),
            }))
            .filter((el) => el.label.length > 0)
        : [];

      const rawComponents = Array.isArray(parsed.visualQuizComponents) ? parsed.visualQuizComponents : [];
      const visualQuizComponents: VisionVisualQuizComponent[] = rawComponents
        .slice(0, 2)
        .map((c: Record<string, unknown>, idx: number): VisionVisualQuizComponent => {
          const diffRaw = String(c.difficulty || 'intermediate');
          const compType: VisionVisualQuizComponent['type'] =
            String(c.type) === 'multiple_choice' ? 'multiple_choice' : 'image_based';
          const compDiff: DifficultyLevel =
            diffRaw === 'beginner' || diffRaw === 'intermediate' || diffRaw === 'advanced'
              ? diffRaw
              : 'intermediate';
          return {
            id: `vision-comp-${idx + 1}-${crypto.randomUUID().slice(0, 6)}`,
            type: compType,
            title: String(c.title || '').trim(),
            visualCue: String(c.visualCue || 'Inspect the labeled regions in the uploaded visual.').trim(),
            cognitiveLevel: String(c.cognitiveLevel || 'understand').trim(),
            options: Array.isArray(c.options)
              ? c.options.map((o: Record<string, unknown>, oIdx: number) => ({
                  id: String(o.id || String.fromCharCode(97 + oIdx)),
                  text: String(o.text || '').trim(),
                }))
              : [],
            correctAnswer: String(c.correctAnswer || 'a'),
            explanation: String(c.explanation || '').trim(),
            topic: String(c.topic || params.topicHint || 'Visual Interpretation').trim(),
            difficulty: compDiff,
          };
        })
        .filter((c) => c.title.length > 4 && c.options.length >= 2);

      const first = visualQuizComponents[0] ?? null;
      const suggestedQuestion: VisionAnalysisResult['suggestedQuestion'] = first
        ? {
            title: first.title,
            options: first.options,
            correctAnswer: first.correctAnswer,
            explanation: first.explanation,
            topic: first.topic,
            difficulty: first.difficulty,
          }
        : null;

      return {
        result: {
          diagramType,
          summary: String(parsed.summary || '').trim(),
          extractedElements,
          detectedConcepts: Array.isArray(parsed.detectedConcepts)
            ? parsed.detectedConcepts.map(String).slice(0, 6)
            : [],
          confidenceLevel,
          uncertaintyNotice:
            String(parsed.uncertaintyNotice || '').trim() ||
            'Visual extractions should be reviewed against original labels and units.',
          visualQuizComponents,
          suggestedQuestion,
        },
        rawResponse: response,
      };
    },
  });

  return { ...result, model };
}
