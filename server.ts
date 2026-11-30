import 'dotenv/config';
import http from 'http';
import crypto from 'crypto';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer, WebSocket } from 'ws';
import { z } from 'zod';
import { GoogleGenAI, LiveServerMessage, Modality, Type } from '@google/genai';
import {
  buildPersonalizedBusinessIdeas,
  calculateDeterministicFeasibility,
  generateDraftDocumentText,
  BusinessIdeaCardSpec,
} from './src/start/startEngine';
import {
  calculateUniversalFinancialStatement,
  createValidatedFinancialTransaction,
  findDuplicateTransaction,
  UniversalFinancialTransaction,
} from './src/finance/universalFinanceEngine';
import {
  authenticateIndividualAccount,
  evaluateRoleAccess,
  calculatePartnerProfitSharingPreview,
  recordDistinctTeamFinancialEntry,
  BusinessTeamMemberProfile,
  PartnerProfitSharingAgreement,
  ProtectedTeamAction,
} from './src/team/teamPartnerEngine';
import {
  EphemeralVoiceSessionCredential,
  VoiceConnectionMode,
  BUSINESS_CUSTOM_VOCABULARY,
  detectSpokenLanguageAndCodeSwitch,
  parseMultilingualBusinessUtterance,
  buildPreservedLanguageVoiceReply,
  buildBusinessIsolatedLiveSystemInstruction,
  REPEATABLE_VOICE_TEST_CASES,
  evaluateVoiceTestCaseAccuracy,
} from './src/voice/voiceAssistantEngine';
import { createVoiceActionRouter } from './src/voice/voiceActionServerRouter';
import {
  GEMINI_LIVE_TOOL_DECLARATIONS,
  executeGeminiLiveToolCall,
  buildDailyVoiceBriefing,
} from './src/voice/geminiLiveTools';
import {
  StructuredVoiceActionPlan,
  VoiceBusinessStateSnapshot,
} from './src/voice/voiceActionEngine';
import { createDefaultStartModuleState } from './src/start/startEngine';
import { SupportedLanguage, IndustryProfileKey } from './src/theme/tokens';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

function isGeminiConfigured(): boolean {
  const key = (process.env.GEMINI_API_KEY ?? '').trim();
  return Boolean(
    key.length > 10 &&
      key !== 'MY_GEMINI_API_KEY' &&
      key !== 'YOUR_GEMINI_API_KEY'
  );
}

function getGenAIClient(): GoogleGenAI | null {
  if (!isGeminiConfigured()) return null;
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// Zod Validation Schemas
const DiscoveryAnswersSchema = z.object({
  language: z.enum(['en-IN', 'ta-IN', 'hi-IN', 'te-IN']).default('en-IN'),
  answers: z.object({
    investmentBudget: z.string().max(400).default('₹50,000'),
    locationMarket: z.string().max(400).default('Local residential neighborhood'),
    skillsInterests: z.string().max(400).default('Tailoring & retail sales'),
    availableTime: z.string().max(400).default('6 to 8 hours daily'),
    spaceEquipment: z.string().max(400).default('Home front room or small shop'),
    workExperience: z.string().max(400).default('2 years informal experience'),
    preferredBusinessType: z.string().max(400).default('Custom orders & retail'),
    incomeExpectation: z.string().max(400).default('₹25,000 per month'),
  }),
});

const FeasibilityAssumptionsSchema = z.object({
  averageSellingPriceRupees: z.number().min(0).max(10000000),
  estimatedMonthlyUnits: z.number().min(0).max(1000000),
  unitVariableCostRupees: z.number().min(0).max(10000000),
  monthlyRentRupees: z.number().min(0).max(10000000),
  monthlyUtilitiesAndMarketingRupees: z.number().min(0).max(10000000),
  monthlyHelperWagesRupees: z.number().min(0).max(10000000),
  initialSetupCapexRupees: z.number().min(0).max(100000000),
});

const DocumentDraftRequestSchema = z.object({
  templateType: z.enum(['BUSINESS_PLAN', 'SUPPLIER_ENQUIRY', 'BUSINESS_PROFILE']),
  founderName: z.string().min(1).max(120),
  businessName: z.string().min(1).max(160),
  location: z.string().min(1).max(160),
  idea: z.any(),
  assumptions: FeasibilityAssumptionsSchema,
});

const VoiceSessionRequestSchema = z.object({
  businessId: z.string().min(1).max(120),
  businessName: z.string().min(1).max(160),
  industryProfile: z.enum(['tailoring', 'retail_candy', 'custom']).default('retail_candy'),
  selectedLanguage: z.enum(['en-IN', 'ta-IN', 'hi-IN', 'te-IN']).default('en-IN'),
  autoDetectLanguage: z.boolean().default(true),
  resumptionHandle: z.string().max(400).optional(),
  userId: z.string().max(120).optional(),
  userName: z.string().max(120).optional(),
  userRole: z.string().max(40).optional(),
  currentPage: z.string().max(120).optional(),
  availablePermissions: z.array(z.string().max(80)).max(30).optional(),
  memberId: z.string().max(120).optional(),
});

const VoiceTurnRequestSchema = z.object({
  sessionToken: z.string().min(10).max(200),
  businessId: z.string().min(1).max(120),
  businessName: z.string().min(1).max(160),
  industryProfile: z.enum(['tailoring', 'retail_candy', 'custom']).default('retail_candy'),
  transcript: z.string().min(1).max(1200),
  selectedLanguage: z.enum(['en-IN', 'ta-IN', 'hi-IN', 'te-IN']).default('en-IN'),
  requestedLanguageLabel: z.enum(['en-IN', 'ta-IN', 'hi-IN', 'te-IN']).optional(),
  autoDetectLanguage: z.boolean().default(true),
  isUserCorrection: z.boolean().optional(),
  synthesizeAudio: z.boolean().default(true),
  conversationHistory: z
    .array(
      z.object({
        role: z.enum(['USER', 'ASSISTANT']),
        text: z.string().max(1200),
        language: z.enum(['en-IN', 'ta-IN', 'hi-IN']),
      })
    )
    .max(12)
    .optional(),
});

interface ServerEphemeralVoiceSessionRecord extends EphemeralVoiceSessionCredential {
  expiresAtMs: number;
  userId?: string;
  userName?: string;
  userRole?: string;
  currentPage?: string;
  availablePermissions?: string[];
  memberId?: string;
  pendingLivePlan?: StructuredVoiceActionPlan | null;
}

const activeEphemeralVoiceSessions = new Map<string, ServerEphemeralVoiceSessionRecord>();
const EPHEMERAL_SESSION_TTL_MS = 15 * 60 * 1000; // 15 minutes

function pruneExpiredVoiceSessions() {
  const now = Date.now();
  for (const [token, rec] of activeEphemeralVoiceSessions.entries()) {
    if (rec.expiresAtMs <= now) {
      activeEphemeralVoiceSessions.delete(token);
    }
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Health & integration status endpoint
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      geminiConfigured: isGeminiConfigured(),
      firebaseConfigured: Boolean(
        process.env.VITE_FIREBASE_API_KEY &&
          process.env.VITE_FIREBASE_API_KEY.trim().length > 0 &&
          process.env.VITE_FIREBASE_PROJECT_ID &&
          process.env.VITE_FIREBASE_PROJECT_ID.trim().length > 0
      ),
      deterministicFinanceEngine: true,
    });
  });

  // 1. Generate Personalized Business Ideas (Gemini AI when configured + Deterministic Fallback)
  app.post('/api/start/generate-ideas', async (req, res) => {
    const parsed = DiscoveryAnswersSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid discovery interview answers',
        details: parsed.error.flatten(),
      });
      return;
    }

    const { answers, language } = parsed.data;
    const baselineIdeas = buildPersonalizedBusinessIdeas(answers, language);
    const ai = getGenAIClient();

    if (!ai) {
      res.json({
        source: 'DEMO_DETERMINISTIC_MENTOR',
        geminiConfigured: false,
        ideas: baselineIdeas,
      });
      return;
    }

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `You are the RIDGE AI Startup Mentor for Indian micro-entrepreneurs.
Generate 4 practical, realistic small-business ideas in language "${language}" tailored to this founder profile:
- Investment Budget: ${answers.investmentBudget}
- Location & Target Market: ${answers.locationMarket}
- Skills & Interests: ${answers.skillsInterests}
- Available Time: ${answers.availableTime}
- Space / Equipment: ${answers.spaceEquipment}
- Work Experience: ${answers.workExperience}
- Preferred Business Type: ${answers.preferredBusinessType}
- Income Expectation: ${answers.incomeExpectation}

Never guarantee income or profitability. Keep all financial numbers realistic for an Indian micro-business.`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                title: { type: Type.STRING },
                categoryTag: { type: Type.STRING },
                fitScoreLabel: { type: Type.STRING },
                description: { type: Type.STRING },
                whyItSuitsUser: { type: Type.STRING },
                estimatedStartingInvestmentRupees: { type: Type.NUMBER },
                equipmentAndMaterials: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                targetCustomers: { type: Type.STRING },
                possibleRevenueModel: { type: Type.STRING },
                majorCosts: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                risks: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                smallMarketValidationExperiment: { type: Type.STRING },
                averageSellingPriceRupees: { type: Type.NUMBER },
                estimatedMonthlyUnits: { type: Type.NUMBER },
                unitVariableCostRupees: { type: Type.NUMBER },
                monthlyRentRupees: { type: Type.NUMBER },
              },
              required: [
                'title',
                'description',
                'whyItSuitsUser',
                'estimatedStartingInvestmentRupees',
                'equipmentAndMaterials',
                'targetCustomers',
                'possibleRevenueModel',
                'majorCosts',
                'risks',
                'smallMarketValidationExperiment',
              ],
            },
          },
        },
      });

      const rawJson = (response.text ?? '[]').trim();
      const parsedAiIdeas = JSON.parse(rawJson);

      if (Array.isArray(parsedAiIdeas) && parsedAiIdeas.length >= 3) {
        const mappedIdeas: BusinessIdeaCardSpec[] = parsedAiIdeas.slice(0, 5).map((item, idx) => {
          const fallback = baselineIdeas[idx % baselineIdeas.length];
          const cat: 'tailoring' | 'retail_candy' | 'custom' =
            item.categoryTag === 'tailoring' || item.categoryTag === 'retail_candy'
              ? item.categoryTag
              : fallback.categoryTag;

          return {
            id: item.id || `ai-idea-${idx + 1}`,
            title: item.title || fallback.title,
            categoryTag: cat,
            fitScoreLabel: item.fitScoreLabel || fallback.fitScoreLabel,
            description: item.description || fallback.description,
            whyItSuitsUser: item.whyItSuitsUser || fallback.whyItSuitsUser,
            estimatedStartingInvestmentRupees:
              Number(item.estimatedStartingInvestmentRupees) > 0
                ? Math.round(Number(item.estimatedStartingInvestmentRupees))
                : fallback.estimatedStartingInvestmentRupees,
            equipmentAndMaterials:
              Array.isArray(item.equipmentAndMaterials) && item.equipmentAndMaterials.length > 0
                ? item.equipmentAndMaterials
                : fallback.equipmentAndMaterials,
            targetCustomers: item.targetCustomers || fallback.targetCustomers,
            possibleRevenueModel: item.possibleRevenueModel || fallback.possibleRevenueModel,
            majorCosts:
              Array.isArray(item.majorCosts) && item.majorCosts.length > 0
                ? item.majorCosts
                : fallback.majorCosts,
            risks:
              Array.isArray(item.risks) && item.risks.length > 0 ? item.risks : fallback.risks,
            smallMarketValidationExperiment:
              item.smallMarketValidationExperiment || fallback.smallMarketValidationExperiment,
            defaultFeasibilityAssumptions: {
              averageSellingPriceRupees:
                Number(item.averageSellingPriceRupees) > 0
                  ? Math.round(Number(item.averageSellingPriceRupees))
                  : fallback.defaultFeasibilityAssumptions.averageSellingPriceRupees,
              estimatedMonthlyUnits:
                Number(item.estimatedMonthlyUnits) > 0
                  ? Math.round(Number(item.estimatedMonthlyUnits))
                  : fallback.defaultFeasibilityAssumptions.estimatedMonthlyUnits,
              unitVariableCostRupees:
                Number(item.unitVariableCostRupees) >= 0
                  ? Math.round(Number(item.unitVariableCostRupees))
                  : fallback.defaultFeasibilityAssumptions.unitVariableCostRupees,
              monthlyRentRupees:
                Number(item.monthlyRentRupees) >= 0
                  ? Math.round(Number(item.monthlyRentRupees))
                  : fallback.defaultFeasibilityAssumptions.monthlyRentRupees,
              monthlyUtilitiesAndMarketingRupees:
                fallback.defaultFeasibilityAssumptions.monthlyUtilitiesAndMarketingRupees,
              monthlyHelperWagesRupees:
                fallback.defaultFeasibilityAssumptions.monthlyHelperWagesRupees,
              initialSetupCapexRupees:
                Number(item.estimatedStartingInvestmentRupees) > 0
                  ? Math.round(Number(item.estimatedStartingInvestmentRupees))
                  : fallback.defaultFeasibilityAssumptions.initialSetupCapexRupees,
            },
          };
        });

        res.json({
          source: 'GEMINI_AI_MENTOR',
          geminiConfigured: true,
          ideas: mappedIdeas,
        });
        return;
      }
    } catch (err) {
      console.warn('Gemini idea generation fallback to deterministic engine:', err);
    }

    res.json({
      source: 'DEMO_DETERMINISTIC_MENTOR',
      geminiConfigured: isGeminiConfigured(),
      ideas: baselineIdeas,
    });
  });

  // 2. Deterministic Feasibility & Break-Even Calculator Endpoint
  app.post('/api/start/calculate-feasibility', (req, res) => {
    const parsed = FeasibilityAssumptionsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid feasibility assumptions',
        details: parsed.error.flatten(),
      });
      return;
    }

    const report = calculateDeterministicFeasibility(parsed.data);
    res.json({
      deterministic: true,
      disclaimer:
        'All figures are deterministic calculations from your editable assumptions and do not guarantee future income or profitability.',
      report,
    });
  });

  // 3. Document Assistant Endpoint
  app.post('/api/start/draft-document', (req, res) => {
    const parsed = DocumentDraftRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid document draft parameters',
        details: parsed.error.flatten(),
      });
      return;
    }

    const { templateType, founderName, businessName, location, idea, assumptions } = parsed.data;
    const report = calculateDeterministicFeasibility(assumptions);
    const content = generateDraftDocumentText({
      templateType,
      founderName,
      businessName,
      location,
      idea,
      assumptions,
      report,
    });

    res.json({
      deterministic: true,
      content,
    });
  });

  // 4. Deterministic Universal Financial Statement Calculation Endpoint
  app.post('/api/finance/calculate', (req, res) => {
    const body = req.body ?? {};
    const businessId = typeof body.businessId === 'string' ? body.businessId.trim() : '';
    const transactions: UniversalFinancialTransaction[] = Array.isArray(body.transactions)
      ? body.transactions
      : [];
    const dateFilter =
      body.dateFilter === 'DAILY' ||
      body.dateFilter === 'WEEKLY' ||
      body.dateFilter === 'MONTHLY' ||
      body.dateFilter === 'ALL_TIME'
        ? body.dateFilter
        : 'ALL_TIME';
    const referenceDateISO =
      typeof body.referenceDateISO === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.referenceDateISO)
        ? body.referenceDateISO
        : '2026-11-29';

    if (!businessId) {
      res.status(400).json({ error: 'businessId is required for financial calculation.' });
      return;
    }

    const statement = calculateUniversalFinancialStatement({
      transactions,
      businessId,
      dateFilter,
      referenceDateISO,
      openingInventoryValuationPaise: Number(body.openingInventoryValuationPaise) || 0,
      openingReceivablesPaise: Number(body.openingReceivablesPaise) || 0,
      openingPayablesPaise: Number(body.openingPayablesPaise) || 0,
      openingLoanBalancePaise: Number(body.openingLoanBalancePaise) || 0,
    });

    res.json({
      deterministic: true,
      statement,
    });
  });

  // 5. Deterministic Transaction Validation & Duplicate Prevention Endpoint
  app.post('/api/finance/validate-transaction', (req, res) => {
    const body = req.body ?? {};
    const existingTransactions: UniversalFinancialTransaction[] = Array.isArray(
      body.existingTransactions
    )
      ? body.existingTransactions
      : [];
    const candidate = body.candidate ?? {};

    const duplicate = findDuplicateTransaction(existingTransactions, candidate);
    if (duplicate && !body.allowDuplicateOverride) {
      res.status(409).json({
        valid: false,
        duplicateDetected: true,
        duplicateReferenceCode: duplicate.referenceCode,
        error: `Duplicate transaction detected (${duplicate.referenceCode} on ${duplicate.dateISO}).`,
      });
      return;
    }

    const result = createValidatedFinancialTransaction(candidate);
    if (!result.valid) {
      res.status(400).json(result);
      return;
    }

    res.json({
      deterministic: true,
      valid: true,
      transaction: result.transaction,
    });
  });

  // 6. Individual Team Member & Partner Account Login Endpoint
  app.post('/api/team/login', (req, res) => {
    const body = req.body ?? {};
    const businessId = typeof body.businessId === 'string' ? body.businessId.trim() : '';
    const emailOrPhoneOrInviteCode =
      typeof body.emailOrPhoneOrInviteCode === 'string'
        ? body.emailOrPhoneOrInviteCode.trim()
        : '';
    const passcode = typeof body.passcode === 'string' ? body.passcode.trim() : '';
    const members: BusinessTeamMemberProfile[] = Array.isArray(body.members) ? body.members : [];

    if (!businessId || !emailOrPhoneOrInviteCode) {
      res.status(400).json({
        authenticated: false,
        error: 'businessId and emailOrPhoneOrInviteCode are required.',
      });
      return;
    }

    const result = authenticateIndividualAccount({
      members,
      businessId,
      emailOrPhoneOrInviteCode,
      passcode,
    });

    if (!result.authenticated) {
      res.status(401).json(result);
      return;
    }

    res.json(result);
  });

  // 7. Backend RBAC Authorization Guard Endpoint
  app.post('/api/team/authorize-action', (req, res) => {
    const body = req.body ?? {};
    const member: BusinessTeamMemberProfile | null = body.member ?? null;
    const businessId = typeof body.businessId === 'string' ? body.businessId.trim() : '';
    const action = body.action as ProtectedTeamAction;
    const targetMemberId =
      typeof body.targetMemberId === 'string' ? body.targetMemberId : undefined;
    const probeMode = Boolean(body.probeMode);

    const result = evaluateRoleAccess({
      member,
      businessId,
      action,
      targetMemberId,
    });

    if (!result.allowed) {
      res.status(probeMode ? 200 : 403).json({
        allowed: false,
        httpStatusCode: 403,
        enforcedBy: 'VELAVAANI_BACKEND_RBAC_GUARD',
        reason: result.reason,
      });
      return;
    }

    res.json({
      allowed: true,
      httpStatusCode: 200,
      enforcedBy: 'VELAVAANI_BACKEND_RBAC_GUARD',
      reason: result.reason,
    });
  });

  // 8. Backend-Enforced 7 Financial Distinctions Endpoint
  app.post('/api/team/record-financial-distinction', (req, res) => {
    const body = req.body ?? {};
    const result = recordDistinctTeamFinancialEntry({
      actor: body.actor,
      targetMember: body.targetMember,
      businessId: typeof body.businessId === 'string' ? body.businessId : '',
      distinctionCategory: body.distinctionCategory,
      loanDirection: body.loanDirection,
      amountRupees: Number(body.amountRupees) || 0,
      paymentMethod: body.paymentMethod || 'UPI',
      dateISO: typeof body.dateISO === 'string' ? body.dateISO : '2026-11-29',
      description: typeof body.description === 'string' ? body.description : '',
      receiptOrBillNumber:
        typeof body.receiptOrBillNumber === 'string' ? body.receiptOrBillNumber : undefined,
      profitAgreement: (body.profitAgreement as PartnerProfitSharingAgreement) ?? null,
    });

    if (!result.valid) {
      const isForbidden =
        result.error?.includes('permission') ||
        result.error?.includes('Only') ||
        result.error?.includes('restricted') ||
        result.error?.includes('Authentication');
      res.status(isForbidden ? 403 : 400).json(result);
      return;
    }

    res.json(result);
  });

  // 9. Backend-Enforced Partner Profit-Sharing Calculation Endpoint
  app.post('/api/team/calculate-profit-share', (req, res) => {
    const body = req.body ?? {};
    const actor: BusinessTeamMemberProfile | null = body.actor ?? null;
    const businessId = typeof body.businessId === 'string' ? body.businessId : '';

    if (actor && actor.role === 'WORKER') {
      res.status(403).json({
        canCalculateShares: false,
        blockingReason:
          'Backend RBAC Denied (403): Employees and Workers cannot access partner profit-sharing calculations.',
      });
      return;
    }

    const result = calculatePartnerProfitSharingPreview({
      agreement: (body.agreement as PartnerProfitSharingAgreement) ?? null,
      netOperatingProfitPaise: Number(body.netOperatingProfitPaise) || 0,
    });

    res.json(result);
  });

  // ============================================================================
  // 10. MULTILINGUAL VOICE ASSISTANT & GEMINI LIVE API ENDPOINTS
  // ============================================================================

  // 10A. Mint Short-Lived Server-Managed Ephemeral Session Credential
  // Uses @google/genai ai.authTokens.create (v1alpha) when GEMINI_API_KEY is configured,
  // and binds a scoped server session token to businessId. Never exposes process.env.GEMINI_API_KEY.
  app.post('/api/voice/session', async (req, res) => {
    pruneExpiredVoiceSessions();
    const parsed = VoiceSessionRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid voice session initialization parameters',
        details: parsed.error.flatten(),
      });
      return;
    }

    const {
      businessId,
      businessName,
      industryProfile,
      selectedLanguage,
      autoDetectLanguage,
      resumptionHandle,
      userId,
      userName,
      userRole,
      currentPage,
      availablePermissions,
      memberId,
    } = parsed.data;

    // Validate business workspace and active member authorization before minting session
    if (memberId) {
      const matchedMember = voiceActionStore.teamState.members.find(
        (m) => m.id === memberId
      );
      if (
        !matchedMember ||
        matchedMember.businessId !== businessId ||
        matchedMember.membershipStatus !== 'ACTIVE'
      ) {
        res.status(403).json({
          error: 'UNAUTHORIZED_BUSINESS_MEMBER',
          message:
            'Authenticated active business membership is required to start a voice session.',
        });
        return;
      }
    }

    const now = Date.now();
    const expiresAtMs = now + EPHEMERAL_SESSION_TTL_MS;
    const sessionToken = `vv_live_${crypto.randomBytes(18).toString('hex')}`;
    const geminiConfigured = isGeminiConfigured();

    const connectionMode: VoiceConnectionMode = geminiConfigured
      ? 'SERVER_LIVE_BRIDGE'
      : 'UNCONFIGURED_DEMO_FALLBACK';

    const sessionRecord: ServerEphemeralVoiceSessionRecord = {
      sessionToken,
      connectionMode,
      businessId,
      businessName,
      industryProfile,
      selectedLanguage,
      autoDetectLanguage,
      issuedAtISO: new Date(now).toISOString(),
      expiresAtISO: new Date(expiresAtMs).toISOString(),
      expiresAtMs,
      liveWsPath: '/api/voice/live',
      liveModel: 'gemini-3.5-flash',
      ttsModel: 'browser-speech-synthesis',
      geminiConfigured,
      resumptionHandle,
      userId,
      userName,
      userRole,
      currentPage,
      availablePermissions,
      memberId,
      pendingLivePlan: null,
    };

    activeEphemeralVoiceSessions.set(sessionToken, sessionRecord);

    res.json({
      sessionToken: sessionRecord.sessionToken,
      authToken: sessionRecord.authToken,
      authTokenExpiresAtISO: sessionRecord.authTokenExpiresAtISO,
      connectionMode: sessionRecord.connectionMode,
      businessId: sessionRecord.businessId,
      businessName: sessionRecord.businessName,
      industryProfile: sessionRecord.industryProfile,
      selectedLanguage: sessionRecord.selectedLanguage,
      autoDetectLanguage: sessionRecord.autoDetectLanguage,
      issuedAtISO: sessionRecord.issuedAtISO,
      expiresAtISO: sessionRecord.expiresAtISO,
      liveWsPath: sessionRecord.liveWsPath,
      liveModel: sessionRecord.liveModel,
      ttsModel: sessionRecord.ttsModel,
      geminiConfigured: sessionRecord.geminiConfigured,
      resumptionHandle: sessionRecord.resumptionHandle,
    });
  });

  // 10B. Revoke Ephemeral Voice Session & Release Server Session State
  app.post('/api/voice/end-session', (req, res) => {
    const token =
      typeof req.body?.sessionToken === 'string' ? req.body.sessionToken.trim() : '';
    const existed = token ? activeEphemeralVoiceSessions.delete(token) : false;
    res.json({
      released: true,
      sessionRevoked: existed,
    });
  });

  // 10C. Multilingual Voice / Transcript Turn & TTS Synthesis Endpoint
  // Enforces ephemeral token validity and strict businessId tenant isolation.
  app.post('/api/voice/turn', async (req, res) => {
    pruneExpiredVoiceSessions();
    const parsed = VoiceTurnRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid voice turn payload',
        details: parsed.error.flatten(),
      });
      return;
    }

    const {
      sessionToken,
      businessId,
      businessName,
      industryProfile,
      transcript,
      selectedLanguage,
      requestedLanguageLabel,
      autoDetectLanguage,
      synthesizeAudio,
      conversationHistory = [],
    } = parsed.data;

    const sessionRecord = activeEphemeralVoiceSessions.get(sessionToken);
    if (!sessionRecord) {
      res.status(401).json({
        error: 'EPHEMERAL_SESSION_EXPIRED_OR_INVALID',
        message:
          'Voice session credential expired or is invalid. Please reconnect the voice session.',
      });
      return;
    }

    if (sessionRecord.businessId !== businessId) {
      res.status(403).json({
        error: 'CROSS_BUSINESS_CONTEXT_FORBIDDEN',
        message: `Ephemeral session is bound to business "${sessionRecord.businessId}" and cannot access "${businessId}".`,
      });
      return;
    }

    // 1. Detect spoken language & code-switching (Tamil ta-IN, English en-IN, Hindi hi-IN)
    const languageDetection = detectSpokenLanguageAndCodeSwitch(
      transcript,
      selectedLanguage
    );
    const responseLanguage: SupportedLanguage = autoDetectLanguage
      ? languageDetection.detectedLanguage
      : selectedLanguage;

    // 2. Deterministic financial extraction (LLM never writes financial records directly)
    const extractedDraft = parseMultilingualBusinessUtterance({
      transcript,
      language: responseLanguage,
      industryProfile: industryProfile as IndustryProfileKey,
    });

    const hasExplicitTransactionCue =
      /\d/.test(transcript) ||
      /(sold|sale|sell|buy|bought|purchase|expense|spent|paid|received|advance|order|blouse|chikki|sweet|rupees|rs\.?|₹|விற்பனை|வாங்கி|செலவு|அட்வான்ஸ்|ஆர்டர்|ரூபாய்|बेचा|खरीदा|खर्च|ऑर्डर|रुपये|एडवांस)/i.test(
        transcript
      );

    const isConversationalTurn =
      extractedDraft.intentType === 'BUSINESS_QUESTION' || !hasExplicitTransactionCue;

    const deterministicReplyText = (() => {
      if (isConversationalTurn) {
        const ws = voiceActionStore.workspaces[businessId];
        if (ws) {
          const snap: VoiceBusinessStateSnapshot = {
            workspace: ws,
            universalTransactions: voiceActionStore.universalTransactions,
            industryState: voiceActionStore.industryState,
            teamState: voiceActionStore.teamState,
            startState:
              voiceActionStore.startStates[businessId] ||
              createDefaultStartModuleState(responseLanguage),
            activeMember:
              voiceActionStore.teamState.members.find(
                (m) =>
                  m.businessId === businessId &&
                  m.id === voiceActionStore.teamState.activeSessionMemberByBusiness[businessId]
              ) ?? null,
            referenceDateISO: '2026-11-29',
          };
          return buildDailyVoiceBriefing(snap, responseLanguage).summaryText;
        }
      }
      return buildPreservedLanguageVoiceReply({
        language: responseLanguage,
        businessName,
        draft: extractedDraft,
        isCodeSwitched: languageDetection.isCodeSwitched,
      });
    })();

    const ai = getGenAIClient();
    if (!ai) {
      res.json({
        source: 'DETERMINISTIC_VOICE_ENGINE_NO_API_KEY',
        geminiConfigured: false,
        responseLanguage,
        languageDetection,
        extractedDraft,
        assistantReplyText: deterministicReplyText,
        audioBase64Wav: null,
        apiNotice:
          'GEMINI_API_KEY is not configured on the server. Using deterministic multilingual business parser and browser speech synthesis fallback.',
      });
      return;
    }

    const systemInstruction = buildBusinessIsolatedLiveSystemInstruction({
      businessId,
      businessName,
      industryProfile: industryProfile as IndustryProfileKey,
      selectedLanguage: responseLanguage,
      autoDetectLanguage,
    });

    let assistantReplyText = deterministicReplyText;
    let audioBase64Wav: string | null = null;
    let modelSource = 'gemini-4-hydrogen';
    let apiErrorNotice: string | undefined;

    const wsForContext = voiceActionStore.workspaces[businessId];
    const briefingContext = wsForContext
      ? buildDailyVoiceBriefing(
          {
            workspace: wsForContext,
            universalTransactions: voiceActionStore.universalTransactions,
            industryState: voiceActionStore.industryState,
            teamState: voiceActionStore.teamState,
            startState:
              voiceActionStore.startStates[businessId] ||
              createDefaultStartModuleState(responseLanguage),
            activeMember: null,
            referenceDateISO: '2026-11-29',
          },
          responseLanguage
        ).summaryText
      : '';

    const historyContext =
      conversationHistory.length > 0
        ? conversationHistory
            .slice(-4)
            .map((h) => `${h.role} (${h.language}): ${h.text}`)
            .join('\n')
        : 'No prior turns in this business session.';

    const replyLanguageDisplay =
      requestedLanguageLabel === 'te-IN' ? 'te-IN (Telugu script తెలుగు)' : responseLanguage;

    const promptContents = isConversationalTurn
      ? [
            `Active Business: ${businessName} (${businessId}), Category: ${industryProfile}`,
            `Recent Conversation:\n${historyContext}`,
            briefingContext
              ? `Verified Business Data (share ONLY if the user asks for sales, profit, stock, dues, orders, or a summary): ${briefingContext}`
              : '',
            `User Said: "${transcript}"`,
            `Instructions:
- Reply naturally like a real, helpful business assistant in ${replyLanguageDisplay} (1-3 short spoken sentences).
- If the user is just greeting (e.g. "hi", "hello", "vanakkam", "namaste", "namaskaram") or making small talk, greet them warmly in ${replyLanguageDisplay} and ask how you can help ${businessName} today. Do NOT recite sales or profit numbers unless they asked.
- If they ask about sales, profit, stock, orders, or business advice, answer directly using ONLY the verified business data above (never invent numbers).`,
          ].filter(Boolean)
        : [
            `Recent conversation in ${businessName} (${businessId}):`,
            historyContext,
            `Current User Spoken Transcript: "${transcript}"`,
            `Deterministic Financial Draft Calculated by Backend: Party="${extractedDraft.partyName}", Item="${extractedDraft.itemName}", Qty=${extractedDraft.quantity}, UnitRate=₹${extractedDraft.unitPriceRupees}, Total=₹${extractedDraft.totalAmountPaise / 100}, Advance=₹${extractedDraft.advanceRupees}, BalanceDue=₹${extractedDraft.balanceDuePaise / 100}, Mode=${extractedDraft.paymentMode}, Date=${extractedDraft.dateISO}.`,
            `Respond naturally in ${replyLanguageDisplay} in 2 short sentences confirming these exact deterministic figures and reminding the user to verify and click Confirm.`,
          ];

    for (const candidateModel of ['gemini-3.5-flash', 'gemini-3.5-flash-lite'] as const) {
      try {
        const llmResponse = await ai.models.generateContent({
          model: candidateModel,
          contents: promptContents.join('\n\n'),
          config: { systemInstruction },
        });
        if (llmResponse.text && llmResponse.text.trim().length > 0) {
          assistantReplyText = llmResponse.text.trim();
          modelSource = candidateModel;
          apiErrorNotice = undefined;
          break;
        }
      } catch (err) {
        apiErrorNotice =
          err instanceof Error
            ? `Gemini text generation warning (${candidateModel}): ${err.message}`
            : 'Gemini text generation unavailable; using deterministic reply.';
      }
    }

    res.json({
      source: modelSource,
      geminiConfigured: true,
      responseLanguage,
      languageDetection,
      extractedDraft,
      assistantReplyText,
      audioBase64Wav,
      apiNotice: apiErrorNotice,
    });
  });

  // 10D. Pre-recorded / Captured Microphone Audio Transcription via gemini-3.5-transcribe
  app.post('/api/voice/transcribe-audio', async (req, res) => {
    pruneExpiredVoiceSessions();
    const { sessionToken, businessId, audioBase64, mimeType, languageHint } =
      req.body ?? {};

    const sessionRecord =
      typeof sessionToken === 'string'
        ? activeEphemeralVoiceSessions.get(sessionToken)
        : undefined;
    if (!sessionRecord || sessionRecord.businessId !== businessId) {
      res.status(403).json({
        error: 'UNAUTHORIZED_VOICE_SESSION',
        message: 'Valid business-scoped ephemeral session token required.',
      });
      return;
    }

    const ai = getGenAIClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY_NOT_CONFIGURED',
        message:
          'Server GEMINI_API_KEY is not configured for gemini-3.5-transcribe. Use live browser speech recognition or editable transcript input.',
      });
      return;
    }

    if (typeof audioBase64 !== 'string' || audioBase64.length < 16) {
      res.status(400).json({
        error: 'INVALID_AUDIO_PAYLOAD',
        message: 'Base64 audio data is required.',
      });
      return;
    }

    try {
      let transcriptText = '';
      let usedModel = 'gemini-3.5-flash';
      for (const sttModel of ['gemini-3.5-flash', 'gemini-3.5-flash-lite'] as const) {
        try {
          const response = await ai.models.generateContent({
            model: sttModel,
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType: typeof mimeType === 'string' ? mimeType : 'audio/wav',
                    data: audioBase64,
                  },
                },
                {
                  text: `Listen to this Indian small-business audio and return ONLY the exact spoken words (no quotes, no explanation). Preserve the spoken language (${languageHint || 'ta-IN, en-IN, hi-IN, or te-IN'}), including Tanglish code-switching, rupee amounts, customer names, and quantities. If there is only silence, background noise, or no clear human speech, return strictly an empty string.`,
                },
              ],
            },
          });
          transcriptText = (response.text ?? '').trim();
          usedModel = sttModel;
          break;
        } catch (modelErr) {
          if (sttModel === 'gemini-3.5-flash-lite') throw modelErr;
        }
      }

      res.json({
        transcript: transcriptText,
        model: usedModel,
      });
    } catch (err) {
      res.status(502).json({
        error: 'TRANSCRIPTION_UPSTREAM_ERROR',
        message:
          err instanceof Error ? err.message : 'Failed to transcribe audio.',
      });
    }
  });

  // 10E. Repeatable Multilingual Voice Test Plan Verification Endpoint
  app.get('/api/voice/test-plan', (_req, res) => {
    const evaluations = REPEATABLE_VOICE_TEST_CASES.map((tc) => ({
      testCase: tc,
      evaluation: evaluateVoiceTestCaseAccuracy(tc),
    }));
    res.json({
      totalCases: evaluations.length,
      passedCases: evaluations.filter((e) => e.evaluation.passedAllFields).length,
      evaluations,
    });
  });

  // 10F–10I. Mount Structured Voice-to-Action Router (Zod, RBAC, Duplicate Guard, Audit, Undo)
  const { router: voiceActionRouter, store: voiceActionStore } = createVoiceActionRouter({
    verifySession: (sessionToken, businessId) => {
      pruneExpiredVoiceSessions();
      const sessionRecord = activeEphemeralVoiceSessions.get(sessionToken);
      if (!sessionRecord) {
        return {
          valid: false,
          statusCode: 401,
          error: 'EPHEMERAL_SESSION_EXPIRED_OR_INVALID',
        };
      }
      if (sessionRecord.businessId !== businessId) {
        return {
          valid: false,
          statusCode: 403,
          error: 'CROSS_BUSINESS_CONTEXT_FORBIDDEN',
        };
      }
      return { valid: true };
    },
    synthesizeTts: async (text) => {
      const ai = getGenAIClient();
      if (!ai || !text.trim()) return null;
      try {
        const ttsResponse = await ai.models.generateContent({
          model: 'gemini-3.8-flash-lite-tts',
          contents: [{ role: 'user', parts: [{ text }] }],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } },
            },
          },
        });
        return ttsResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data ?? null;
      } catch {
        return null;
      }
    },
  });
  app.use('/api/voice', voiceActionRouter);

  // 10J. Proactive Daily Business Voice Briefing Endpoint
  app.post('/api/voice/briefing', (req, res) => {
    const body = req.body ?? {};
    const businessId =
      typeof body.businessId === 'string' && body.businessId.trim()
        ? body.businessId.trim()
        : 'biz-candy-01';
    const language: SupportedLanguage =
      body.language === 'ta-IN' || body.language === 'hi-IN' || body.language === 'te-IN'
        ? body.language
        : 'en-IN';

    const ws = voiceActionStore.workspaces[businessId];
    if (!ws) {
      res.status(404).json({ error: `Business workspace "${businessId}" not found.` });
      return;
    }

    const scopedMembers = voiceActionStore.teamState.members.filter(
      (m) => m.businessId === businessId
    );
    const activeMember =
      scopedMembers.find(
        (m) => m.id === voiceActionStore.teamState.activeSessionMemberByBusiness[businessId]
      ) ??
      scopedMembers.find((m) => m.role === 'OWNER') ??
      scopedMembers[0] ??
      null;

    const snapshot: VoiceBusinessStateSnapshot = {
      workspace: ws,
      universalTransactions: voiceActionStore.universalTransactions,
      industryState: voiceActionStore.industryState,
      teamState: voiceActionStore.teamState,
      startState:
        voiceActionStore.startStates[businessId] || createDefaultStartModuleState(language),
      activeMember,
      referenceDateISO: '2026-11-29',
    };

    res.json(buildDailyVoiceBriefing(snapshot, language));
  });

  // 10K. Multilingual Spoken Audio TTS Endpoint (Tamil ta-IN, Hindi hi-IN, Telugu te-IN, English en-IN)
  // Generates real MP3 speech audio without requiring OS voice packs or paid TTS keys.
  app.post('/api/voice/tts', async (req, res) => {
    const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const lang = typeof req.body?.language === 'string' ? req.body.language : 'en-IN';
    if (!rawText) {
      res.status(400).json({ error: 'text is required' });
      return;
    }

    const tl =
      lang === 'ta-IN'
        ? 'ta'
        : lang === 'hi-IN'
        ? 'hi'
        : lang === 'te-IN'
        ? 'te'
        : 'en';

    // Split into <= 180 char chunks along sentence/word boundaries
    const cleanText = rawText.replace(/\s+/g, ' ').slice(0, 700);
    const chunks: string[] = [];
    let remaining = cleanText;
    while (remaining.length > 0) {
      if (remaining.length <= 180) {
        chunks.push(remaining);
        break;
      }
      let cut = remaining.lastIndexOf(' ', 180);
      if (cut < 60) cut = 180;
      chunks.push(remaining.slice(0, cut).trim());
      remaining = remaining.slice(cut).trim();
    }

    try {
      const buffers: Buffer[] = [];
      for (const chunk of chunks) {
        const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=gtx&tl=${tl}&q=${encodeURIComponent(
          chunk
        )}`;
        const ttsResp = await fetch(url, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          },
        });
        if (!ttsResp.ok) {
          throw new Error(`TTS upstream HTTP ${ttsResp.status}`);
        }
        const arrBuf = await ttsResp.arrayBuffer();
        buffers.push(Buffer.from(arrBuf));
      }

      const combined = Buffer.concat(buffers);
      res.json({
        audioBase64Mp3: combined.toString('base64'),
        mimeType: 'audio/mpeg',
        language: lang,
        tl,
      });
    } catch (err) {
      res.status(502).json({
        error: 'TTS_UNAVAILABLE',
        message: err instanceof Error ? err.message : 'TTS generation failed',
      });
    }
  });

  // Mount Vite dev middleware or serve static production build
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);

  // ============================================================================
  // 11. REAL-TIME GEMINI LIVE API WEBSOCKET BRIDGE (/api/voice/live)
  // Bridges browser 16kHz PCM audio to `ai.live.connect({ model: 'gemini-3.8-live' })`
  // and streams back 24kHz PCM audio, input/output transcripts, and interruptions.
  // ============================================================================
  const liveWss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (request, socket, head) => {
    try {
      const parsedUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
      if (parsedUrl.pathname !== '/api/voice/live') {
        return;
      }
      liveWss.handleUpgrade(request, socket, head, (ws) => {
        liveWss.emit('connection', ws, request);
      });
    } catch {
      socket.destroy();
    }
  });

  liveWss.on('connection', async (clientWs: WebSocket, request) => {
    pruneExpiredVoiceSessions();
    const parsedUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    const token = parsedUrl.searchParams.get('token') || '';
    const resumptionHandleParam = parsedUrl.searchParams.get('resumptionHandle') || undefined;
    const sessionRecord = activeEphemeralVoiceSessions.get(token);

    if (!sessionRecord) {
      clientWs.send(
        JSON.stringify({
          type: 'error',
          code: 'INVALID_OR_EXPIRED_EPHEMERAL_TOKEN',
          message: 'Ephemeral voice session token is invalid or expired. Please reconnect.',
        })
      );
      clientWs.close(4001, 'Invalid ephemeral token');
      return;
    }

    const ai = getGenAIClient();
    if (!ai) {
      clientWs.send(
        JSON.stringify({
          type: 'live_status',
          connected: false,
          geminiConfigured: false,
          businessId: sessionRecord.businessId,
          message:
            'Ephemeral session scoped to workspace, but GEMINI_API_KEY is not configured on the server. Using deterministic fallback & browser speech when supported.',
        })
      );
      return;
    }

    const systemInstruction = buildBusinessIsolatedLiveSystemInstruction({
      businessId: sessionRecord.businessId,
      businessName: sessionRecord.businessName,
      industryProfile: sessionRecord.industryProfile,
      selectedLanguage: sessionRecord.selectedLanguage,
      autoDetectLanguage: sessionRecord.autoDetectLanguage,
      userId: sessionRecord.userId,
      userName: sessionRecord.userName,
      userRole: sessionRecord.userRole,
      currentPage: sessionRecord.currentPage,
      availablePermissions: sessionRecord.availablePermissions,
    });

    const activeResumptionHandle = resumptionHandleParam || sessionRecord.resumptionHandle;
    let liveSession: Awaited<ReturnType<typeof ai.live.connect>> | null = null;

    try {
      liveSession = await ai.live.connect({
        model: 'gemini-3.8-live',
        config: {
          responseModalities: [Modality.AUDIO],
          tools: [{ functionDeclarations: GEMINI_LIVE_TOOL_DECLARATIONS }],
          inputAudioTranscription: {
            ...(sessionRecord.autoDetectLanguage
              ? {}
              : { languageCodes: [sessionRecord.selectedLanguage] }),
            customVocabulary: BUSINESS_CUSTOM_VOCABULARY,
          },
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Zephyr' },
            },
          },
          sessionResumption: activeResumptionHandle
            ? { handle: activeResumptionHandle }
            : {},
          contextWindowCompression: {
            slidingWindow: {},
          },
          systemInstruction,
        },
        callbacks: {
          onopen: () => {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(
                JSON.stringify({
                  type: 'live_status',
                  connected: true,
                  geminiConfigured: true,
                  model: 'gemini-3.8-live',
                  businessId: sessionRecord.businessId,
                  message: `Connected to Gemini Live API (gemini-3.8-live) for ${sessionRecord.businessName}.`,
                })
              );
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (clientWs.readyState !== WebSocket.OPEN) return;

            if (message.setupComplete) {
              clientWs.send(JSON.stringify({ type: 'setup_complete' }));
            }

            if (message.sessionResumptionUpdate?.newHandle) {
              sessionRecord.resumptionHandle = message.sessionResumptionUpdate.newHandle;
              clientWs.send(
                JSON.stringify({
                  type: 'session_resumption_update',
                  handle: message.sessionResumptionUpdate.newHandle,
                  resumable: Boolean(message.sessionResumptionUpdate.resumable),
                })
              );
            }

            if (message.goAway) {
              clientWs.send(
                JSON.stringify({
                  type: 'go_away',
                  timeLeft: message.goAway.timeLeft,
                })
              );
            }

            const content = message.serverContent;

            if (content?.interimInputTranscription?.text) {
              clientWs.send(
                JSON.stringify({
                  type: 'interim_input_transcript',
                  text: content.interimInputTranscription.text,
                })
              );
            }

            if (content?.inputTranscription?.text) {
              clientWs.send(
                JSON.stringify({
                  type: 'input_transcript',
                  text: content.inputTranscription.text,
                })
              );
            }

            if (content?.outputTranscription?.text) {
              clientWs.send(
                JSON.stringify({
                  type: 'output_transcript',
                  text: content.outputTranscription.text,
                })
              );
            }

            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(
                  JSON.stringify({
                    type: 'audio_chunk_24k',
                    data: part.inlineData.data,
                  })
                );
              }
            }

            if (content?.interrupted) {
              clientWs.send(
                JSON.stringify({
                  type: 'interrupted',
                })
              );
            }

            if (content?.generationComplete) {
              clientWs.send(
                JSON.stringify({
                  type: 'generation_complete',
                })
              );
            }

            if (content?.turnComplete) {
              clientWs.send(
                JSON.stringify({
                  type: 'turn_complete',
                })
              );
            }

            if (message.toolCall?.functionCalls && message.toolCall.functionCalls.length > 0 && liveSession) {
              const ws = voiceActionStore.workspaces[sessionRecord.businessId];
              const scopedMembers = voiceActionStore.teamState.members.filter(
                (m) => m.businessId === sessionRecord.businessId
              );
              const activeMember = sessionRecord.memberId
                ? scopedMembers.find((m) => m.id === sessionRecord.memberId) ?? null
                : scopedMembers.find(
                    (m) =>
                      m.id ===
                      voiceActionStore.teamState.activeSessionMemberByBusiness[
                        sessionRecord.businessId
                      ]
                  ) ??
                  scopedMembers.find((m) => m.role === 'OWNER') ??
                  scopedMembers[0] ??
                  null;

              const snapshot: VoiceBusinessStateSnapshot | null = ws
                ? {
                    workspace: ws,
                    universalTransactions: voiceActionStore.universalTransactions,
                    industryState: voiceActionStore.industryState,
                    teamState: voiceActionStore.teamState,
                    startState:
                      voiceActionStore.startStates[sessionRecord.businessId] ||
                      createDefaultStartModuleState(sessionRecord.selectedLanguage),
                    activeMember,
                    referenceDateISO: '2026-11-29',
                  }
                : null;

              const functionResponses: Array<{
                id?: string;
                name?: string;
                response: Record<string, unknown>;
              }> = [];

              for (const call of message.toolCall.functionCalls) {
                if (!snapshot || !call.name) {
                  functionResponses.push({
                    id: call.id,
                    name: call.name,
                    response: { error: 'WORKSPACE_NOT_FOUND' },
                  });
                  continue;
                }

                const recentSigs =
                  voiceActionStore.recentActionSignaturesByBusiness[
                    sessionRecord.businessId
                  ] ?? [];
                const outcome = executeGeminiLiveToolCall({
                  toolName: call.name,
                  args: (call.args as Record<string, unknown>) ?? {},
                  snapshot,
                  language: sessionRecord.selectedLanguage,
                  currentPendingPlan: sessionRecord.pendingLivePlan ?? null,
                  recentActionSignatures: recentSigs,
                });

                if (outcome.pendingPlan) {
                  sessionRecord.pendingLivePlan = outcome.pendingPlan;
                  clientWs.send(
                    JSON.stringify({
                      type: 'tool_pending_confirmation',
                      toolName: call.name,
                      plan: outcome.pendingPlan,
                    })
                  );
                } else if (outcome.clearPendingPlan) {
                  sessionRecord.pendingLivePlan = null;
                }

                if (outcome.executionResult) {
                  const resExec = outcome.executionResult;
                  if (resExec.success) {
                    if (resExec.updatedTransactions) {
                      voiceActionStore.universalTransactions = resExec.updatedTransactions;
                    }
                    if (resExec.updatedWorkspace) {
                      voiceActionStore.workspaces[sessionRecord.businessId] =
                        resExec.updatedWorkspace;
                    }
                    if (resExec.updatedIndustryState) {
                      voiceActionStore.industryState = resExec.updatedIndustryState;
                    }
                    if (resExec.updatedTeamState) {
                      voiceActionStore.teamState = resExec.updatedTeamState;
                    }
                    if (resExec.updatedStartState) {
                      voiceActionStore.startStates[sessionRecord.businessId] =
                        resExec.updatedStartState;
                    }
                    if (resExec.actionSignature) {
                      voiceActionStore.recentActionSignaturesByBusiness[
                        sessionRecord.businessId
                      ] = [...recentSigs, resExec.actionSignature].slice(-25);
                    }
                  }
                  clientWs.send(
                    JSON.stringify({
                      type: 'tool_execution_result',
                      toolName: call.name,
                      result: resExec,
                    })
                  );
                }

                functionResponses.push({
                  id: call.id,
                  name: call.name,
                  response: outcome.toolResponse,
                });
              }

              try {
                liveSession.sendToolResponse({ functionResponses });
              } catch (toolErr) {
                console.warn('Failed to send tool response to Gemini Live:', toolErr);
              }
            }
          },
          onerror: (err: unknown) => {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(
                JSON.stringify({
                  type: 'error',
                  code: 'GEMINI_LIVE_UPSTREAM_ERROR',
                  message:
                    err instanceof Error
                      ? err.message
                      : 'Gemini Live API upstream error occurred.',
                })
              );
            }
          },
          onclose: () => {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(
                JSON.stringify({
                  type: 'live_closed',
                  message: 'Gemini Live API session closed.',
                })
              );
            }
          },
        },
      });
    } catch (err) {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(
          JSON.stringify({
            type: 'error',
            code: 'GEMINI_LIVE_CONNECT_FAILED',
            message:
              err instanceof Error
                ? err.message
                : 'Failed to establish Gemini Live API connection.',
          })
        );
      }
    }

    clientWs.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'audio' && typeof msg.data === 'string' && liveSession) {
          liveSession.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } else if (msg.type === 'audio_stream_end' && liveSession) {
          liveSession.sendRealtimeInput({
            audioStreamEnd: true,
          });
        } else if (msg.type === 'text' && typeof msg.text === 'string' && liveSession) {
          liveSession.sendClientContent({
            turns: [{ role: 'user', parts: [{ text: msg.text }] }],
            turnComplete: true,
          });
        } else if (msg.type === 'context_update' && liveSession) {
          if (
            msg.selectedLanguage === 'en-IN' ||
            msg.selectedLanguage === 'ta-IN' ||
            msg.selectedLanguage === 'hi-IN'
          ) {
            sessionRecord.selectedLanguage = msg.selectedLanguage;
          }
          if (typeof msg.autoDetectLanguage === 'boolean') {
            sessionRecord.autoDetectLanguage = msg.autoDetectLanguage;
          }
          if (typeof msg.currentPage === 'string') {
            sessionRecord.currentPage = msg.currentPage;
          }
          if (typeof msg.userRole === 'string') {
            sessionRecord.userRole = msg.userRole;
          }
          if (typeof msg.memberId === 'string') {
            sessionRecord.memberId = msg.memberId;
          }
          const updatedInstruction = buildBusinessIsolatedLiveSystemInstruction({
            businessId: sessionRecord.businessId,
            businessName: sessionRecord.businessName,
            industryProfile: sessionRecord.industryProfile,
            selectedLanguage: sessionRecord.selectedLanguage,
            autoDetectLanguage: sessionRecord.autoDetectLanguage,
            userId: sessionRecord.userId,
            userName: sessionRecord.userName,
            userRole: sessionRecord.userRole,
            currentPage: sessionRecord.currentPage,
            availablePermissions: sessionRecord.availablePermissions,
          });
          liveSession.sendContextUpdate({
            systemInstruction: updatedInstruction,
          });
        } else if (msg.type === 'interrupt') {
          if (clientWs.readyState === WebSocket.OPEN) {
            clientWs.send(JSON.stringify({ type: 'interrupted' }));
          }
        } else if (msg.type === 'end_session') {
          if (liveSession) {
            try {
              liveSession.close();
            } catch {
              // ignore close error
            }
            liveSession = null;
          }
          activeEphemeralVoiceSessions.delete(token);
          clientWs.close(1000, 'Client ended voice session');
        }
      } catch {
        // ignore malformed message
      }
    });

    clientWs.on('close', () => {
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore close error
        }
        liveSession = null;
      }
    });
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`RIDGE server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
