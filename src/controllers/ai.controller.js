/**
 * SHERA AI — AI Chat, Routing & Tool Orchestration Controller
 *
 * Handles versioned conversational requests and tool calling loops:
 *   - Evaluates commands against Action Gate
 *   - Directs queries through AI Router with Tool Registry declarations
 *   - Intercepts tool calls and validates schemas
 *   - Manages device execution dispatch and result handling
 *   - Generates natural, truthful responses reflecting real execution
 */

const { actionGateService } = require('../services/actionGate.service');
const { aiRouterService } = require('../services/aiRouter.service');
const { conversationContextService } = require('../services/conversationContext.service');
const { conversationSessionService } = require('../services/conversationSession.service');
const { personalityService } = require('../services/personality.service');
const { toolRegistryService } = require('../services/toolRegistry.service');
const { toolOrchestratorService } = require('../services/toolOrchestrator.service');
const { screenOrchestratorService } = require('../services/screenOrchestrator.service');
const { communicationOrchestratorService } = require('../services/communicationOrchestrator.service');
const { proactiveIntelligenceService, resolveTimezone } = require('../services/proactiveIntelligence.service');
const indianVoiceRouter = require('../services/indianVoiceRouter.service');
const speechNormalizer = require('../services/speechNormalizer.service');
const logger = require('../utils/logger');

/**
 * Handle incoming conversational chat or tool execution turn.
 * POST /api/v1/ai/chat
 */
async function chat(req, res) {
  try {
    const {
      message,
      conversationId: incomingConvId,
      turnId,
      language = 'auto',
      sttLanguage,
      preferredLanguage,
      voiceGender,
      timezone,
      userName,
      conversationMode,
      userPrefs,
      toolResult,
      authResult = null,
    } = req.body || {};
    const resolvedTimezone = resolveTimezone(timezone);

    const conversationId =
      incomingConvId && typeof incomingConvId === 'string' && incomingConvId.trim()
        ? incomingConvId.trim()
        : `conv_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

    const session = conversationSessionService.getOrCreateSession(conversationId, { language });

    // ── Duplicate Turn Protection ──
    if (turnId && conversationSessionService.isTurnProcessed(conversationId, turnId)) {
      logger.info(`[AIChat] Duplicate turn detected: "${turnId}" (convId=${conversationId}). Ignoring.`);
      return res.status(200).json({
        success: true,
        isDuplicate: true,
        status: 'DUPLICATE_TURN_IGNORED',
        text: session.lastAssistantResponse || 'Request already processed.',
        conversationId,
        turnId,
      });
    }

    // ── Case 1: Client reporting back a device tool execution result ──
    if (toolResult && typeof toolResult === 'object') {
      const { toolName, callId } = toolResult;

      // Duplicate tool execution protection
      if (callId && conversationSessionService.isCallProcessed(conversationId, callId)) {
        logger.info(`[AIChat] Duplicate tool callId detected: "${callId}" (convId=${conversationId}). Ignoring.`);
        return res.status(200).json({
          success: true,
          status: 'DUPLICATE_CALL_IGNORED',
          text: 'Action already recorded.',
          conversationId,
        });
      }

      const normalizedResult = toolOrchestratorService.normalizeResult(toolName, toolResult);

      logger.info(
        `[AIChat] Received device tool result for "${toolName}" (convId=${conversationId}, success=${normalizedResult.success})`
      );

      // Record normalized tool result into conversational session
      conversationSessionService.addTurn(conversationId, {
        turnId,
        role: 'tool',
        toolResult: normalizedResult,
        toolCall: { name: toolName, callId },
        language,
      });

      const history = conversationContextService.getHistory(conversationId);
      const promptSessionContext = conversationSessionService.buildAiPromptContext(conversationId);
      const effectiveLocale = session.currentLanguage && session.currentLanguage !== 'auto'
        ? session.currentLanguage
        : (language !== 'auto' ? language : 'en-IN');
      const systemInstruction = personalityService.getSystemInstruction({
        language: effectiveLocale,
        detectedMode: session.currentMode || effectiveLocale,
        voiceGender,
        userName,
        deviceTimezone: resolvedTimezone,
        lastToolResult: session.lastToolResult,
        sessionContext: promptSessionContext,
      });

      // Feed real tool result into model turn for concise natural confirmation
      const messages = [];
      if (history.length === 0) {
        // If session was evicted or fresh request, ensure valid preceding turns
        messages.push({
          role: 'user',
          content: `Action requested: ${toolName}`,
        });
        messages.push({
          role: 'assistant',
          content: '',
          toolCall: {
            name: toolName,
            arguments: normalizedResult.details || {},
            callId: callId || 'call_default',
          },
        });
      } else {
        messages.push(...history);
      }

      messages.push({
        role: 'tool',
        name: toolName,
        toolCallId: callId || 'call_default',
        content: JSON.stringify(normalizedResult),
      });

      const routerResult = await aiRouterService.chatWithTools(messages, {
        systemInstruction,
        temperature: 0.6,
        maxTokens: 300,
        disableTools: true, // Don't call further tools on result turn
      });

      const replyText = routerResult.text || (normalizedResult.success ? 'Done.' : 'Action failed.');

      // Save assistant reply in session and context
      conversationSessionService.addTurn(conversationId, {
        role: 'assistant',
        content: replyText,
      });

      const replyDetection = indianVoiceRouter.detectLanguageAndMode({
        text: replyText,
        sttLanguage,
        preferredLanguage: preferredLanguage || (language !== 'auto' ? language : ''),
        previousLanguage: session.currentLanguage,
      });
      const { spokenText } = speechNormalizer.normalizeForSpeech(replyText, {
        locale: replyDetection.locale,
        mode: replyDetection.mode,
      });

      return res.status(200).json({
        success: true,
        status: 'COMPLETED',
        text: replyText,
        spokenText,
        detectedLocale: replyDetection.locale,
        detectedMode: replyDetection.mode,
        provider: routerResult.provider,
        model: routerResult.model,
        conversationId,
        toolExecuted: normalizedResult,
        toolSummary: session.lastToolResult?.summary || null,
        fallbackOccurred: !!routerResult.fallbackOccurred,
      });
    }

    // ── Case 2: New user message ──
    if (!message || typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'INVALID_INPUT',
          message: 'The "message" or "toolResult" field is required.',
        },
      });
    }

    const trimmedMessage = message.trim();

    // ── Global & Multilingual Cancellation Check ──
    if (conversationSessionService.isCancellation(trimmedMessage)) {
      logger.info(`[AIChat] Global cancellation detected: "${trimmedMessage}" (convId=${conversationId})`);
      communicationOrchestratorService.cancelSession(conversationId);
      conversationSessionService.clearPendingTasks(conversationId);
      const cancelText = language.startsWith('hi') || /रद्द|रोको|बंद/i.test(trimmedMessage)
        ? 'रद्द कर दिया।'
        : language.startsWith('mr') || /रद्द|नको|थांबा/i.test(trimmedMessage)
        ? 'रद्द केले.'
        : language.startsWith('gu') || /રદ|રોકો/i.test(trimmedMessage)
        ? 'રદ કર્યું.'
        : 'Cancelled.';

      conversationSessionService.addTurn(conversationId, {
        turnId,
        role: 'user',
        content: trimmedMessage,
      });
      conversationSessionService.addTurn(conversationId, {
        role: 'assistant',
        content: cancelText,
      });

      return res.status(200).json({
        success: true,
        cancelled: true,
        status: 'CANCELLED',
        text: cancelText,
        conversationId,
      });
    }

    // ── Contextual Reference Resolution Check ──
    const refResolution = conversationSessionService.resolveReferences(trimmedMessage, session);

    if (refResolution.resolved) {
      // 1. Contextual Tool Call (e.g. "turn it off" -> set_flashlight(false))
      if (refResolution.type === 'TOOL_CALL') {
        const plannedToolCall = {
          toolName: refResolution.toolName,
          arguments: refResolution.arguments,
          callId: `call_${refResolution.toolName}_${Date.now()}`,
        };
        logger.info(`[AIChat] Reference resolved to tool call:`, plannedToolCall);

        const decision = toolOrchestratorService.processToolCall(plannedToolCall, { authResult });

        if (decision.action === 'DISPATCH_TO_DEVICE') {
          conversationSessionService.addTurn(conversationId, {
            turnId,
            role: 'user',
            content: trimmedMessage,
            intent: decision.toolName,
            mentionedEntity: refResolution.targetEntity,
            toolCall: {
              name: decision.toolName,
              arguments: decision.arguments,
              callId: decision.callId,
            },
          });

          return res.status(200).json({
            success: true,
            status: 'REQUIRES_DEVICE_EXECUTION',
            requiresClientExecution: true,
            toolCall: {
              callId: decision.callId,
              toolName: decision.toolName,
              arguments: decision.arguments,
              timeout: decision.timeout,
              executionLayer: decision.executionLayer,
            },
            conversationId,
            riskLevel: decision.riskLevel,
            requiresAdminVoice: false,
            requiresDevice2FA: false,
            fallbackOccurred: false,
          });
        }
      }

      // 2. Verified Context Answer (e.g. "Tell me again" / "What was my battery?")
      if (refResolution.type === 'VERIFIED_CONTEXT_ANSWER' && refResolution.lastToolResult) {
        logger.info(`[AIChat] Reference resolved to verified context:`, refResolution.lastToolResult);
        const resSummary = refResolution.lastToolResult;
        let replyText = '';
        if (resSummary.tool === 'get_battery_status') {
          replyText =
            language.startsWith('hi') || /kitni|kiti/i.test(trimmedMessage)
              ? `आपकी बैटरी ${resSummary.level}% पर है।`
              : `Your battery is at ${resSummary.level}%.`;
        } else {
          replyText = resSummary.summary || 'Done.';
        }

        conversationSessionService.addTurn(conversationId, {
          turnId,
          role: 'user',
          content: trimmedMessage,
        });
        conversationSessionService.addTurn(conversationId, {
          role: 'assistant',
          content: replyText,
        });

        return res.status(200).json({
          success: true,
          status: 'COMPLETED',
          text: replyText,
          conversationId,
          groundedInContext: true,
        });
      }

      // 3. Cancel Communication Reference ("don't call him")
      if (refResolution.type === 'CANCEL_COMMUNICATION') {
        communicationOrchestratorService.cancelSession(conversationId);
        conversationSessionService.clearPendingTasks(conversationId);
        const replyText = 'Okay, cancelled.';
        conversationSessionService.addTurn(conversationId, {
          turnId,
          role: 'user',
          content: trimmedMessage,
        });
        conversationSessionService.addTurn(conversationId, {
          role: 'assistant',
          content: replyText,
        });
        return res.status(200).json({
          success: true,
          status: 'CANCELLED',
          text: replyText,
          conversationId,
        });
      }

      // 4. Update SMS Message Reference ("change the message to 7:30")
      if (refResolution.type === 'UPDATE_SMS_MESSAGE' && refResolution.newMessage) {
        const commSession = communicationOrchestratorService.getSession(conversationId);
        if (commSession) {
          commSession.message = refResolution.newMessage;
          const commResult = await communicationOrchestratorService.processCommunicationRequest({
            query: `message ${commSession.contactQuery || commSession.selectedPhoneNumber} ${refResolution.newMessage}`,
            conversationId,
            authResult,
          });
          if (commResult && commResult.handled) {
            conversationSessionService.addTurn(conversationId, {
              turnId,
              role: 'user',
              content: trimmedMessage,
              toolCall: commResult.toolCall || null,
            });
            return res.status(200).json({
              success: commResult.success,
              status: commResult.status,
              requiresClientExecution: !!commResult.toolCall,
              toolCall: commResult.toolCall,
              text: commResult.message,
              message: commResult.message,
              conversationId,
            });
          }
        }
      }
    }

    if (refResolution.needsClarification) {
      const clarificationText = 'Could you please clarify what you would like me to do?';
      conversationSessionService.addTurn(conversationId, {
        turnId,
        role: 'user',
        content: trimmedMessage,
      });
      conversationSessionService.addTurn(conversationId, {
        role: 'assistant',
        content: clarificationText,
      });
      return res.status(200).json({
        success: true,
        status: 'NEEDS_CLARIFICATION',
        text: clarificationText,
        conversationId,
      });
    }

    // Phase 15E.1: Global owner-only voice policy check (before fast paths, tools, or cloud AI)
    if (req.body?.origin === 'voice' || req.body?.enforceOwnerVoice === true) {
      const preClass = actionGateService.classify(trimmedMessage);
      const ownerGate = actionGateService.authorizeVoiceOwner(
        preClass,
        req.body?.ownerVerificationProof || null
      );
      if (!ownerGate.authorized) {
        return res.status(403).json({
          success: false,
          status: 'OWNER_VERIFICATION_REQUIRED',
          riskLevel: preClass.riskLevel,
          ownerOnlyEnforced: true,
          message: ownerGate.message,
          conversationId,
        });
      }
    }

    // 1. Evaluate intent through Action Gate
    const actionClassification = actionGateService.classify(trimmedMessage);
    const { riskLevel, actionIntent, requiresAdminVoice, requiresDevice2FA, toolExecutionDeferred } =
      actionClassification;

    logger.info(
      `[AIChat] Processing message (convId=${conversationId}): "${trimmedMessage.slice(0, 50)}..." [Risk: ${riskLevel}]`
    );

    // If classified as CRITICAL / HIGH intent and not authorized:
    if (requiresAdminVoice) {
      const authDecision = actionGateService.authorize(actionClassification, authResult);
      if (!authDecision.authorized) {
        return res.status(200).json({
          success: false,
          status: 'AUTHORIZATION_REQUIRED',
          riskLevel,
          requiresAdminVoice: true,
          requiresDevice2FA,
          message: authDecision.message,
          conversationId,
        });
      }
    }

    // 2. Communication Orchestrator Check (Phase 13D)
    const commResult = await communicationOrchestratorService.processCommunicationRequest({
      query: trimmedMessage,
      conversationId,
      authResult,
    });

    if (commResult && commResult.handled) {
      if (commResult.toolCall) {
        conversationSessionService.addTurn(conversationId, {
          turnId,
          role: 'user',
          content: trimmedMessage,
          intent: commResult.toolCall.toolName,
          toolCall: commResult.toolCall,
        });
        return res.status(200).json({
          success: commResult.success,
          status: commResult.status,
          requiresClientExecution: true,
          toolCall: commResult.toolCall,
          communicationResult: commResult.communicationResult,
          message: commResult.message,
          text: commResult.message,
          conversationId,
        });
      }

      // Track pending communication task in session
      if (commResult.requiresUserAction) {
        session.currentPendingTask = {
          type: 'COMMUNICATION',
          status: commResult.status,
          prompt: commResult.message,
        };
        session.pendingCommunicationTask = commResult.status;
      }

      conversationSessionService.addTurn(conversationId, {
        turnId,
        role: 'user',
        content: trimmedMessage,
      });
      conversationSessionService.addTurn(conversationId, {
        role: 'assistant',
        content: commResult.message,
      });

      return res.status(200).json({
        success: commResult.success,
        status: commResult.status,
        requiresUserAction: commResult.requiresUserAction,
        message: commResult.message,
        text: commResult.message,
        candidates: commResult.candidates,
        phoneOptions: commResult.phoneOptions,
        conversationId,
      });
    }

    // 2.5 Proactive Reminder & Task Deterministic Parser (Phase 14D)
    const reminderParsed = proactiveIntelligenceService.parseReminderCommand(trimmedMessage, {
      timezone: resolvedTimezone,
      turnId,
    });

    if (reminderParsed.handled) {
      if (reminderParsed.isDuplicate) {
        return res.status(200).json({
          success: true,
          isDuplicate: true,
          status: 'DUPLICATE_TURN_IGNORED',
          text: reminderParsed.message,
          conversationId,
          turnId,
        });
      }

      if (reminderParsed.needsClarification) {
        conversationSessionService.addTurn(conversationId, {
          turnId,
          role: 'user',
          content: trimmedMessage,
        });
        conversationSessionService.addTurn(conversationId, {
          role: 'assistant',
          content: reminderParsed.message,
        });
        return res.status(200).json({
          success: true,
          status: 'NEEDS_CLARIFICATION',
          errorCode: reminderParsed.errorCode,
          text: reminderParsed.message,
          conversationId,
        });
      }

      if (reminderParsed.invalid) {
        conversationSessionService.addTurn(conversationId, {
          turnId,
          role: 'user',
          content: trimmedMessage,
        });
        conversationSessionService.addTurn(conversationId, {
          role: 'assistant',
          content: reminderParsed.message,
        });
        return res.status(200).json({
          success: false,
          status: reminderParsed.status || 'INVALID_REMINDER_DATE',
          errorCode: reminderParsed.errorCode,
          text: reminderParsed.message,
          message: reminderParsed.message,
          conversationId,
        });
      }

      if (reminderParsed.toolCall) {
        const plannedCall = {
          toolName: reminderParsed.toolCall.toolName,
          arguments: reminderParsed.toolCall.arguments,
          callId: `call_${reminderParsed.toolCall.toolName}_${Date.now()}`,
        };
        const decision = toolOrchestratorService.processToolCall(plannedCall, { authResult });

        if (decision.action === 'AUTHORIZATION_REQUIRED') {
          return res.status(200).json({
            success: false,
            status: 'AUTHORIZATION_REQUIRED',
            toolName: decision.toolName,
            riskLevel: decision.riskLevel,
            requiresAdminVoice: decision.requiresAdminVoice,
            requiresDevice2FA: decision.requiresDevice2FA,
            message: decision.errorMessage,
            conversationId,
          });
        }

        if (decision.action === 'REJECTED') {
          return res.status(200).json({
            success: false,
            status: 'TOOL_REJECTED',
            errorCode: decision.errorCode,
            message: decision.errorMessage,
            conversationId,
          });
        }

        if (decision.action === 'DISPATCH_TO_DEVICE') {
          conversationSessionService.addTurn(conversationId, {
            turnId,
            role: 'user',
            content: trimmedMessage,
            intent: decision.toolName,
            toolCall: {
              name: decision.toolName,
              arguments: decision.arguments,
              callId: decision.callId,
            },
          });

          return res.status(200).json({
            success: true,
            status: 'REQUIRES_DEVICE_EXECUTION',
            requiresClientExecution: true,
            toolCall: {
              callId: decision.callId,
              toolName: decision.toolName,
              arguments: decision.arguments,
              timeout: decision.timeout,
              executionLayer: decision.executionLayer,
            },
            conversationId,
            riskLevel: decision.riskLevel,
            requiresAdminVoice: false,
            requiresDevice2FA: false,
            fallbackOccurred: false,
          });
        }
      }
    }

    const taskParsed = proactiveIntelligenceService.parseTaskCommand(trimmedMessage, { turnId });
    if (taskParsed.handled) {
      if (taskParsed.isDuplicate) {
        return res.status(200).json({
          success: true,
          isDuplicate: true,
          status: 'DUPLICATE_TURN_IGNORED',
          text: taskParsed.message,
          conversationId,
          turnId,
        });
      }

      if (taskParsed.needsClarification) {
        conversationSessionService.addTurn(conversationId, {
          turnId,
          role: 'user',
          content: trimmedMessage,
        });
        conversationSessionService.addTurn(conversationId, {
          role: 'assistant',
          content: taskParsed.message,
        });
        return res.status(200).json({
          success: true,
          status: 'NEEDS_CLARIFICATION',
          errorCode: taskParsed.errorCode,
          text: taskParsed.message,
          conversationId,
        });
      }

      if (taskParsed.toolCall) {
        const plannedCall = {
          toolName: taskParsed.toolCall.toolName,
          arguments: taskParsed.toolCall.arguments,
          callId: `call_${taskParsed.toolCall.toolName}_${Date.now()}`,
        };
        const decision = toolOrchestratorService.processToolCall(plannedCall, { authResult });

        if (decision.action === 'AUTHORIZATION_REQUIRED') {
          return res.status(200).json({
            success: false,
            status: 'AUTHORIZATION_REQUIRED',
            toolName: decision.toolName,
            riskLevel: decision.riskLevel,
            requiresAdminVoice: decision.requiresAdminVoice,
            requiresDevice2FA: decision.requiresDevice2FA,
            message: decision.errorMessage,
            conversationId,
          });
        }

        if (decision.action === 'REJECTED') {
          return res.status(200).json({
            success: false,
            status: 'TOOL_REJECTED',
            errorCode: decision.errorCode,
            message: decision.errorMessage,
            conversationId,
          });
        }

        if (decision.action === 'DISPATCH_TO_DEVICE') {
          conversationSessionService.addTurn(conversationId, {
            turnId,
            role: 'user',
            content: trimmedMessage,
            intent: decision.toolName,
            toolCall: {
              name: decision.toolName,
              arguments: decision.arguments,
              callId: decision.callId,
            },
          });

          return res.status(200).json({
            success: true,
            status: 'REQUIRES_DEVICE_EXECUTION',
            requiresClientExecution: true,
            toolCall: {
              callId: decision.callId,
              toolName: decision.toolName,
              arguments: decision.arguments,
              timeout: decision.timeout,
              executionLayer: decision.executionLayer,
            },
            conversationId,
            riskLevel: decision.riskLevel,
            requiresAdminVoice: false,
            requiresDevice2FA: false,
            fallbackOccurred: false,
          });
        }
      }
    }

    // 2.6 Deterministic Fast-Path Device Commands (Phase 14D.1 — avoids LLM roundtrip, preserves Action Gate!)
    const fastPathTool = resolveDeterministicDeviceCommand(trimmedMessage);
    if (fastPathTool) {
      const plannedFastCall = {
        toolName: fastPathTool.toolName,
        arguments: fastPathTool.arguments,
        callId: `call_fast_${fastPathTool.toolName}_${Date.now()}`,
      };
      const decision = toolOrchestratorService.processToolCall(plannedFastCall, { authResult });
      if (decision.action === 'AUTHORIZATION_REQUIRED') {
        return res.status(200).json({
          success: false,
          status: 'AUTHORIZATION_REQUIRED',
          toolName: decision.toolName,
          riskLevel: decision.riskLevel,
          requiresAdminVoice: decision.requiresAdminVoice,
          requiresDevice2FA: decision.requiresDevice2FA,
          message: decision.errorMessage,
          conversationId,
        });
      }
      if (decision.action === 'DISPATCH_TO_DEVICE') {
        logger.info(`[AIChat] Fast-path dispatched "${decision.toolName}" (0 LLM roundtrip)`);
        conversationSessionService.addTurn(conversationId, {
          turnId,
          role: 'user',
          content: trimmedMessage,
          intent: decision.toolName,
          toolCall: { name: decision.toolName, arguments: decision.arguments, callId: decision.callId },
        });
        return res.status(200).json({
          success: true,
          status: 'REQUIRES_DEVICE_EXECUTION',
          requiresClientExecution: true,
          fastPath: true,
          toolCall: {
            callId: decision.callId,
            toolName: decision.toolName,
            arguments: decision.arguments,
            timeout: decision.timeout,
            executionLayer: decision.executionLayer,
          },
          conversationId,
          riskLevel: decision.riskLevel,
          requiresAdminVoice: false,
          requiresDevice2FA: false,
          fallbackOccurred: false,
        });
      }
    }

    // 3. Detect Indian language & mode and retrieve short-term conversation context
    const inputDetection = indianVoiceRouter.detectLanguageAndMode({
      text: trimmedMessage,
      sttLanguage,
      preferredLanguage: preferredLanguage || (language !== 'auto' ? language : ''),
      previousLanguage: session.currentLanguage,
    });
    session.currentLanguage = inputDetection.locale;
    session.currentMode = inputDetection.mode;

    const history = conversationContextService.getHistory(conversationId);
    const messages = [...history, { role: 'user', content: trimmedMessage }];

    // 3. System instruction with personality, session context & Indian dialect guidance
    const promptSessionContext = conversationSessionService.buildAiPromptContext(conversationId);
    const systemInstruction = personalityService.getSystemInstruction({
      actionIntent,
      language: inputDetection.locale,
      detectedMode: inputDetection.mode,
      voiceGender,
      userName,
      conversationMode,
      userPrefs,
      deviceTimezone: resolvedTimezone,
      sessionContext: promptSessionContext,
      lastToolResult: session.lastToolResult,
      pendingTask: session.currentPendingTask,
    });

    // 4. Request generation with tools enabled
    const routerResult = await aiRouterService.chatWithTools(messages, {
      systemInstruction,
      temperature: 0.7,
      maxTokens: 600,
    });

    // 5. Check if provider returned a tool call
    if (Array.isArray(routerResult.toolCalls) && routerResult.toolCalls.length > 0) {
      const toolCall = routerResult.toolCalls[0];
      logger.info(`[AIChat] AI proposed tool call: ${toolCall.toolName} with args:`, toolCall.arguments);

      const decision = toolOrchestratorService.processToolCall(toolCall, { authResult });

      if (decision.action === 'DISPATCH_TO_DEVICE') {
        // Record user turn and assistant tool-call intent into conversation session
        conversationSessionService.addTurn(conversationId, {
          turnId,
          role: 'user',
          content: trimmedMessage,
          intent: decision.toolName,
          toolCall: {
            name: decision.toolName,
            arguments: decision.arguments,
            callId: decision.callId,
          },
        });

        return res.status(200).json({
          success: true,
          status: 'REQUIRES_DEVICE_EXECUTION',
          requiresClientExecution: true,
          toolCall: {
            callId: decision.callId,
            toolName: decision.toolName,
            arguments: decision.arguments,
            timeout: decision.timeout,
            executionLayer: decision.executionLayer,
          },
          conversationId,
          riskLevel: decision.riskLevel,
          requiresAdminVoice: false,
          requiresDevice2FA: false,
          fallbackOccurred: !!routerResult.fallbackOccurred,
        });
      }

      if (decision.action === 'AUTHORIZATION_REQUIRED') {
        return res.status(200).json({
          success: false,
          status: 'AUTHORIZATION_REQUIRED',
          toolName: decision.toolName,
          riskLevel: decision.riskLevel,
          requiresAdminVoice: decision.requiresAdminVoice,
          requiresDevice2FA: decision.requiresDevice2FA,
          message: decision.errorMessage,
          conversationId,
        });
      }

      if (decision.action === 'REJECTED') {
        return res.status(200).json({
          success: false,
          status: 'TOOL_REJECTED',
          errorCode: decision.errorCode,
          message: decision.errorMessage,
          conversationId,
        });
      }
    }

    // 6. Conversational response without tool call
    const textReply = routerResult.text || '';
    conversationSessionService.addTurn(conversationId, {
      turnId,
      role: 'user',
      content: trimmedMessage,
    });
    conversationSessionService.addTurn(conversationId, {
      role: 'assistant',
      content: textReply,
    });

    const replyDetection = indianVoiceRouter.detectLanguageAndMode({
      text: textReply,
      sttLanguage,
      preferredLanguage: preferredLanguage || (language !== 'auto' ? language : ''),
      previousLanguage: session.currentLanguage,
    });
    const { spokenText } = speechNormalizer.normalizeForSpeech(textReply, {
      locale: replyDetection.locale,
      mode: replyDetection.mode,
    });

    return res.status(200).json({
      success: true,
      status: 'COMPLETED',
      text: textReply,
      spokenText,
      detectedLocale: replyDetection.locale,
      detectedMode: replyDetection.mode,
      provider: routerResult.provider,
      model: routerResult.model,
      conversationId,
      actionIntent: actionIntent || null,
      riskLevel,
      requiresAdminVoice,
      requiresDevice2FA,
      toolExecutionDeferred,
      fallbackOccurred: !!routerResult.fallbackOccurred,
    });
  } catch (err) {
    logger.error(`[AIChat] Chat processing error: ${err.message}`);
    return res.status(500).json({
      success: false,
      error: {
        code: 'AI_ROUTER_ERROR',
        message: err.message || 'Failed to process AI request.',
      },
    });
  }
}

/**
 * List all active tools in the Tool Registry.
 * GET /api/v1/ai/tools
 */
function getTools(req, res) {
  try {
    const tools = toolRegistryService.getTools(true);
    return res.status(200).json({
      success: true,
      count: tools.length,
      tools,
    });
  } catch (err) {
    logger.error(`[AIChat] Tools listing error: ${err.message}`);
    return res.status(500).json({
      success: false,
      error: {
        code: 'TOOL_REGISTRY_ERROR',
        message: err.message,
      },
    });
  }
}

/**
 * Get AI brain and router diagnostic status.
 * GET /api/v1/ai/status
 */
function getStatus(req, res) {
  try {
    const routerStatus = aiRouterService.getStatus();
    const activeSessions = conversationContextService.getActiveSessionCount();
    const toolsCount = toolRegistryService.getTools(true).length;

    return res.status(200).json({
      success: true,
      service: 'shera-ai-brain',
      router: routerStatus,
      activeContextSessions: activeSessions,
      registeredToolsCount: toolsCount,
    });
  } catch (err) {
    logger.error(`[AIChat] Status error: ${err.message}`);
    return res.status(500).json({
      success: false,
      error: {
        code: 'STATUS_ERROR',
        message: err.message,
      },
    });
  }
}

/**
 * Clear a conversation context session.
 * DELETE /api/v1/ai/context/:conversationId
 */
function clearContext(req, res) {
  const { conversationId } = req.params;
  if (conversationId) {
    conversationContextService.clear(conversationId);
  }
  return res.status(200).json({
    success: true,
    message: `Context for conversation ${conversationId} cleared.`,
  });
}

/**
 * Controlled screen execution step (Phase 11B).
 * POST /api/v1/ai/screen/step
 */
async function executeScreenStep(req, res) {
  try {
    const {
      goal,
      screenContext,
      iteration = 1,
      previousScreen = null,
      actionPlanOverride = null,
      authResult = null,
      accessibilityEnabled = true,
    } = req.body || {};

    const decision = await screenOrchestratorService.processControlledStep({
      goal,
      screenContext,
      iteration: Number(iteration) || 1,
      previousScreen,
      actionPlanOverride,
      authResult,
      accessibilityEnabled: accessibilityEnabled !== false,
    });

    return res.status(200).json(decision);
  } catch (err) {
    logger.error(`[AIChat] Screen step error: ${err.message}`);
    return res.status(500).json({
      success: false,
      status: 'EXECUTION_FAILED',
      errorCode: 'SCREEN_STEP_ERROR',
      errorMessage: err.message,
    });
  }
}

/**
 * Get conversation session diagnostics for developer dashboard (Phase 14C).
 * GET /api/v1/ai/session/:conversationId
 */
function getSessionDiagnostics(req, res) {
  const { conversationId } = req.params;
  const diag = conversationSessionService.getDiagnostics(conversationId);
  return res.status(200).json({
    success: true,
    diagnostics: diag,
  });
}

/**
 * Deterministic fast-path resolver for common LOW/PUBLIC device commands (Phase 14D.1).
 * Avoids LLM roundtrips while ALWAYS routing through Tool Orchestrator + Action Gate.
 * @param {string} utterance
 * @returns {{ toolName: string, arguments: Object } | null}
 */
function resolveDeterministicDeviceCommand(utterance) {
  if (!utterance || typeof utterance !== 'string') return null;
  const raw = utterance.trim();
  const lower = raw.toLowerCase();

  // Never hijack reminder/task/communication/complex multi-clause commands
  if (/\b(remind|reminder|task|call|sms|message|whatsapp|pay|send|transfer|email|alarm|timer|why|how|explain)\b/i.test(lower)) {
    return null;
  }

  // 1. Battery percentage
  if (
    /\b(battery|charge)\b/i.test(lower) &&
    /\b(percentage|percent|level|status|kitni|kitna|kiti|how\s+much|check|batao|sang|saang)\b/i.test(lower)
  ) {
    return { toolName: 'get_battery_status', arguments: {} };
  }
  if (/(बैटरी|बॅटरी).*(कितनी|किती|चेक|बताओ|सांग)/.test(raw)) {
    return { toolName: 'get_battery_status', arguments: {} };
  }

  // 2. Current time
  if (
    /^(?:hey\s+shera[,\s]+|shera[,\s]+)?(?:what(?:'s|\s+is)\s+the\s+time|what\s+time\s+is\s+it|current\s+time|time\s+(?:kya|batao|sang|saang)|kitne\s+baje|kiti\s+vajle)[.?!।]*$/i.test(lower) ||
    /(किती\s*वाजले|टाइम\s*क्या|समय\s*क्या)/.test(raw)
  ) {
    return { toolName: 'get_device_time', arguments: {} };
  }

  // 3. Flashlight on / off
  if (/\b(flashlight|torch|flash)\b/i.test(lower) || /(फ्लॅशलाइट|टॉर्च)/.test(raw)) {
    if (/\b(off|band|close|disable|stop)\b/i.test(lower) || /(बंद)/.test(raw)) {
      return { toolName: 'set_flashlight', arguments: { enabled: false } };
    }
    if (/\b(on|chalu|start|enable|open)\b/i.test(lower) || /(चालू|ऑन|सुरू)/.test(raw)) {
      return { toolName: 'set_flashlight', arguments: { enabled: true } };
    }
  }

  // 4. Volume adjustment (set/mute/max)
  if (/\b(volume|sound|awaaz|awaz)\b/i.test(lower)) {
    const numMatch = lower.match(/\b(\d{1,3})\s*%?\b/);
    if (numMatch) {
      const level = Math.max(0, Math.min(100, Number(numMatch[1])));
      const stream = /\balarm\b/i.test(lower) ? 'alarm' : /\bring\b/i.test(lower) ? 'ring' : /\bnotif/i.test(lower) ? 'notification' : 'media';
      return { toolName: 'set_volume', arguments: { stream, level } };
    }
    if (/\b(mute|zero|band|silent)\b/i.test(lower)) {
      return { toolName: 'set_volume', arguments: { stream: 'media', level: 0 } };
    }
    if (/\b(full|max|100)\b/i.test(lower)) {
      return { toolName: 'set_volume', arguments: { stream: 'media', level: 100 } };
    }
  }

  // 5. Open calculator
  if (
    (/\bcalculator\b/i.test(lower) && /\b(open|launch|kholo|khol|chalu|ughad)\b/i.test(lower)) ||
    /(कॅल्क्युलेटर|कैलकुलेटर).*(खोल|उघड|चालू)/.test(raw)
  ) {
    return { toolName: 'open_app', arguments: { app: 'calculator' } };
  }

  return null;
}

module.exports = {
  chat,
  getTools,
  getStatus,
  clearContext,
  executeScreenStep,
  getSessionDiagnostics,
  resolveDeterministicDeviceCommand,
};
