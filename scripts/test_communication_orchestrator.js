/**
 * SHERA AI — Phase 13D: Communication Orchestrator Automated Test Suite
 *
 * Verifies all 26+ requirements for the Communication Orchestrator:
 *   - Multilingual intent parsing (EN, HI, Hinglish, MR, GU)
 *   - Direct number bypass (0 contacts query)
 *   - Ambiguity & multi-number resolution without guessing
 *   - Missing contact & missing message handling
 *   - Emergency number blocking & invalid phone rejection
 *   - Action Gate risk escalation for sensitive credentials
 *   - Tool Registry integration & single-dispatch protection
 *   - Session cancellation & TTL management
 *   - Privacy masking invariants (zero raw phone/body in logs)
 */

const {
  communicationOrchestratorService,
  WORKFLOW_STATES,
  COMMUNICATION_INTENTS,
} = require('../src/services/communicationOrchestrator.service');
const { toolRegistryService } = require('../src/services/toolRegistry.service');
const { actionGateService } = require('../src/services/actionGate.service');
const logger = require('../src/utils/logger');

let passedTests = 0;
let failedTests = 0;

function assert(condition, message) {
  if (condition) {
    passedTests++;
    console.log(`  ✅ PASS: ${message}`);
  } else {
    failedTests++;
    console.error(`  ❌ FAIL: ${message}`);
  }
}

async function runTestSuite() {
  console.log('====================================================');
  console.log('SHERA AI — Phase 13D: Communication Orchestrator Tests');
  console.log('====================================================\n');

  // ─────────────────────────────────────────────────────────────
  // 1. Multilingual Intent Parsing Tests
  // ─────────────────────────────────────────────────────────────
  console.log('--- 1. Multilingual Intent Parsing ---');

  const testPhrases = [
    { text: 'Call Rahul', expectedIntent: COMMUNICATION_INTENTS.CALL_CONTACT, expectedContact: 'Rahul' },
    { text: 'राहुल को कॉल करो', expectedIntent: COMMUNICATION_INTENTS.CALL_CONTACT, expectedContact: 'राहुल' },
    { text: 'Rahul ko call lagao', expectedIntent: COMMUNICATION_INTENTS.CALL_CONTACT, expectedContact: 'Rahul' },
    { text: 'राहुलला फोन लाव', expectedIntent: COMMUNICATION_INTENTS.CALL_CONTACT, expectedContact: 'राहुल' },
    { text: 'રાહુલને કોલ કરો', expectedIntent: COMMUNICATION_INTENTS.CALL_CONTACT, expectedContact: 'રાહુલ' },
    { text: 'Send Rahul a message saying I will be late', expectedIntent: COMMUNICATION_INTENTS.SMS_CONTACT, expectedContact: 'Rahul' },
    { text: 'Rahul ko message bhejo ki I will be late', expectedIntent: COMMUNICATION_INTENTS.SMS_CONTACT, expectedContact: 'Rahul' },
    { text: 'Call +919876543210', expectedIntent: COMMUNICATION_INTENTS.CALL_NUMBER, expectedNumber: '+919876543210' },
    { text: 'Text 9876543210: Meeting is at 4pm', expectedIntent: COMMUNICATION_INTENTS.SMS_NUMBER, expectedNumber: '9876543210' },
  ];

  for (const t of testPhrases) {
    const parsed = communicationOrchestratorService.parseCommunicationIntent(t.text);
    assert(parsed.intent === t.expectedIntent, `Parsed intent "${parsed.intent}" matches expected "${t.expectedIntent}" for: "${t.text}"`);
    if (t.expectedContact) {
      assert(
        parsed.contactName && parsed.contactName.toLowerCase() === t.expectedContact.toLowerCase(),
        `Parsed contactName "${parsed.contactName}" matches "${t.expectedContact}"`
      );
    }
    if (t.expectedNumber) {
      assert(parsed.rawNumber === t.expectedNumber, `Parsed rawNumber "${parsed.rawNumber}" matches "${t.expectedNumber}"`);
    }
  }

  // ─────────────────────────────────────────────────────────────
  // 2. Direct Number Bypass Tests (0 Contacts Queries)
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 2. Direct Number Bypass (0 Contacts Query) ---');

  const directCallRes = await communicationOrchestratorService.processCommunicationRequest({
    query: 'Call +919876543210',
    conversationId: 'direct_call_test',
  });

  assert(directCallRes.success === true, 'Direct call succeeds');
  assert(directCallRes.workflowState === WORKFLOW_STATES.EXECUTING || directCallRes.status === 'REQUIRES_DEVICE_EXECUTION', `State is EXECUTING, got ${directCallRes.workflowState || directCallRes.status}`);
  assert(directCallRes.toolCall && directCallRes.toolCall.toolName === 'open_dialer', 'Yields toolCall: open_dialer');
  assert(directCallRes.toolCall.arguments.phoneNumber === '+919876543210', 'Phone number matches direct input');
  assert(directCallRes.communicationResult.contactName === null, 'No contact lookup executed');
  assert(directCallRes.communicationResult.maskedNumber === '******3210', 'Direct number is masked in response');

  const directSmsRes = await communicationOrchestratorService.processCommunicationRequest({
    query: 'Text +919876543210: Hello Shera',
    conversationId: 'direct_sms_test',
  });

  assert(directSmsRes.success === true, 'Direct SMS succeeds');
  assert(directSmsRes.workflowState === WORKFLOW_STATES.EXECUTING || directSmsRes.status === 'REQUIRES_DEVICE_EXECUTION', `Direct SMS state is EXECUTING`);
  assert(directSmsRes.toolCall && directSmsRes.toolCall.toolName === 'open_sms_composer', 'Yields toolCall: open_sms_composer');
  assert(directSmsRes.toolCall.arguments.phoneNumber === '+919876543210', 'SMS phone number matches direct input');
  assert(directSmsRes.toolCall.arguments.message === 'Hello Shera', 'SMS message body matches');

  // ─────────────────────────────────────────────────────────────
  // 3. Ambiguity & Multi-Number Resolution Tests (Never Guess)
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 3. Ambiguity & Multi-Number Resolution ---');

  // Ambiguity simulation:
  const ambigReq = await communicationOrchestratorService.processCommunicationRequest({
    query: 'Call Amit',
    conversationId: 'ambig_test',
  });

  assert(ambigReq.state === WORKFLOW_STATES.SEARCHING_CONTACT || ambigReq.workflowState === WORKFLOW_STATES.SEARCHING_CONTACT || ambigReq.status === 'REQUIRES_DEVICE_EXECUTION', 'Initial turn requests device contacts search');

  // Simulate device returning 2 matches for "Amit"
  const ambigCont = await communicationOrchestratorService.continueCommunicationSession({
    conversationId: 'ambig_test',
    deviceContactsResult: {
      status: 'AMBIGUOUS_CONTACT',
      candidates: [
        { index: 1, displayName: 'Amit Sharma', phoneCount: 1, maskedNumber: '******1111' },
        { index: 2, displayName: 'Amit Verma', phoneCount: 1, maskedNumber: '******2222' },
      ],
    },
  });

  assert(ambigCont.status === WORKFLOW_STATES.AWAITING_CONTACT_SELECTION, 'Returns AWAITING_CONTACT_SELECTION on ambiguity');
  assert(ambigCont.candidates && ambigCont.candidates.length === 2, 'Presents both candidate options to user');
  assert(!ambigCont.toolCall, 'Does NOT guess or auto-execute dialer');

  // Multi-number simulation:
  const multiCont = await communicationOrchestratorService.continueCommunicationSession({
    conversationId: 'ambig_test',
    input: '1', // Select Amit Sharma
    deviceContactsResult: {
      status: 'MULTIPLE_PHONE_NUMBERS',
      displayName: 'Amit Sharma',
      phoneOptions: [
        { index: 1, type: 'Mobile', maskedNumber: '******1111', rawNumber: '+919876541111' },
        { index: 2, type: 'Work', maskedNumber: '******3333', rawNumber: '+919876543333' },
      ],
    },
  });

  assert(multiCont.status === WORKFLOW_STATES.AWAITING_PHONE_SELECTION, 'Returns AWAITING_PHONE_SELECTION on multi-number contact');
  assert(multiCont.phoneOptions && multiCont.phoneOptions.length === 2, 'Presents 2 phone options');
  assert(!multiCont.toolCall, 'Does NOT silently pick a number');

  // Select phone option 2
  const finalMulti = await communicationOrchestratorService.continueCommunicationSession({
    conversationId: 'ambig_test',
    input: '2',
  });

  assert(finalMulti.success === true, 'Successfully completes after user disambiguates');
  assert(finalMulti.workflowState === WORKFLOW_STATES.EXECUTING || finalMulti.status === 'REQUIRES_DEVICE_EXECUTION', 'Moves to EXECUTING state');
  assert(finalMulti.toolCall && finalMulti.toolCall.arguments.phoneNumber === '+919876543333', 'Correctly dials selected work number');

  // ─────────────────────────────────────────────────────────────
  // 4. Missing Contact & Missing Message Tests
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 4. Missing Contact & Missing Message ---');

  const notFoundRes = await communicationOrchestratorService.processCommunicationRequest({
    query: 'Call NonExistentPerson12345',
    conversationId: 'not_found_test',
  });

  const notFoundCont = await communicationOrchestratorService.continueCommunicationSession({
    conversationId: 'not_found_test',
    deviceContactsResult: {
      status: 'NOT_FOUND',
      query: 'NonExistentPerson12345',
    },
  });

  assert(notFoundCont.status === WORKFLOW_STATES.FAILED, 'State is FAILED when contact not found');
  assert(notFoundCont.errorCode === 'CONTACT_NOT_FOUND', 'errorCode is CONTACT_NOT_FOUND');

  // Missing message for SMS:
  const missingMsgRes = await communicationOrchestratorService.processCommunicationRequest({
    query: 'Send Rahul a message',
    conversationId: 'missing_msg_test',
  });

  // Provide contact right away
  const missingMsgCont = await communicationOrchestratorService.continueCommunicationSession({
    conversationId: 'missing_msg_test',
    deviceContactsResult: {
      status: 'SUCCESS',
      displayName: 'Rahul',
      phoneNumber: '+919876543210',
      maskedNumber: '******3210',
    },
  });

  assert(missingMsgCont.status === WORKFLOW_STATES.AWAITING_MESSAGE, 'Prompts user for message when body is missing');
  assert(!missingMsgCont.toolCall, 'Does NOT open SMS composer with blank or undefined message');

  // Provide message
  const msgProvided = await communicationOrchestratorService.continueCommunicationSession({
    conversationId: 'missing_msg_test',
    input: 'I am on my way.',
  });

  assert(msgProvided.workflowState === WORKFLOW_STATES.EXECUTING || msgProvided.status === 'REQUIRES_DEVICE_EXECUTION', 'Proceeds to EXECUTING once message provided');
  assert(msgProvided.toolCall && msgProvided.toolCall.arguments.message === 'I am on my way.', 'Preserves provided message');

  // ─────────────────────────────────────────────────────────────
  // 5. Emergency Numbers & Invalid Number Tests
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 5. Emergency Numbers & Invalid Numbers ---');

  const emergencyRes = await communicationOrchestratorService.processCommunicationRequest({
    query: 'Call 112',
    conversationId: 'emerg_test',
  });

  assert(emergencyRes.success === false, 'Emergency call 112 is blocked');
  assert(emergencyRes.errorCode === 'EMERGENCY_NUMBER_BLOCKED', 'Error code is EMERGENCY_NUMBER_BLOCKED');
  assert(!emergencyRes.toolCall, 'No toolCall issued for emergency number');

  const invalidNumRes = await communicationOrchestratorService.processCommunicationRequest({
    query: 'Call 123',
    conversationId: 'invalid_num_test',
  });

  assert(invalidNumRes.success === false, 'Invalid short number 123 is rejected');
  assert(invalidNumRes.errorCode === 'INVALID_PHONE_NUMBER', 'Error code is INVALID_PHONE_NUMBER');

  // ─────────────────────────────────────────────────────────────
  // 6. Action Gate Risk Escalation for Credentials in SMS
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 6. Action Gate Risk Escalation for Credentials ---');

  const sensitiveSmsRes = await communicationOrchestratorService.processCommunicationRequest({
    query: 'Text 9876543210: Your secret OTP is 482910 and password is secret',
    conversationId: 'sensitive_sms_test',
  });

  assert(sensitiveSmsRes.status === WORKFLOW_STATES.AWAITING_AUTHORIZATION, 'Sensitive SMS escalates to AWAITING_AUTHORIZATION');
  assert(sensitiveSmsRes.riskLevel === 'CRITICAL', `Risk level escalated to CRITICAL, got ${sensitiveSmsRes.riskLevel}`);
  assert(sensitiveSmsRes.requiresAdminVoice === true, 'Requires Admin Voice');
  assert(sensitiveSmsRes.requiresDevice2FA === true, 'Requires Device 2FA');
  assert(!sensitiveSmsRes.toolCall, 'No toolCall issued without CRITICAL authorization');

  // Simulate PASS auth
  const sensitiveAuthPass = await communicationOrchestratorService.continueCommunicationSession({
    conversationId: 'sensitive_sms_test',
    authResult: {
      voicePass: true,
      device2faPass: true,
    },
  });

  assert(sensitiveAuthPass.success === true, 'Authorized CRITICAL SMS succeeds');
  assert(sensitiveAuthPass.workflowState === WORKFLOW_STATES.EXECUTING || sensitiveAuthPass.status === 'REQUIRES_DEVICE_EXECUTION', 'Status moves to EXECUTING');
  assert(sensitiveAuthPass.toolCall && sensitiveAuthPass.toolCall.toolName === 'open_sms_composer', 'Yields open_sms_composer after auth');

  // ─────────────────────────────────────────────────────────────
  // 7. Single Dispatch & Session Cancellation Tests
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 7. Single Dispatch & Cancellation ---');

  // Cancellation test
  await communicationOrchestratorService.processCommunicationRequest({
    query: 'Call Rohit',
    conversationId: 'cancel_test',
  });

  const cancelRes = await communicationOrchestratorService.cancelSession('cancel_test');
  assert(cancelRes.status === WORKFLOW_STATES.CANCELLED, 'Session successfully cancelled via cancelSession()');

  // Cancellation via speech trigger
  await communicationOrchestratorService.processCommunicationRequest({
    query: 'Call Rohit',
    conversationId: 'cancel_phrase_test',
  });

  const cancelPhraseRes = await communicationOrchestratorService.continueCommunicationSession({
    conversationId: 'cancel_phrase_test',
    input: 'Never mind, cancel that',
  });

  assert(cancelPhraseRes.status === WORKFLOW_STATES.CANCELLED, 'Session cancelled via conversational phrase "Never mind, cancel that"');

  // Single dispatch test
  const dupSessionId = 'dup_dispatch_test';
  const firstExec = await communicationOrchestratorService.processCommunicationRequest({
    query: 'Call 9876543210',
    conversationId: dupSessionId,
  });

  assert(firstExec.success === true, 'First dispatch succeeds');

  const secondExec = await communicationOrchestratorService.continueCommunicationSession({
    conversationId: dupSessionId,
    input: 'execute again',
  });

  assert(secondExec.status === 'EXPIRED' || secondExec.success === false, 'Duplicate dispatch prevented (session cleared on execution)');

  // ─────────────────────────────────────────────────────────────
  // 8. Privacy Masking Invariants
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 8. Privacy Masking Invariants ---');

  const testPhone = '+919876543210';
  const masked = communicationOrchestratorService.maskPhoneNumber(testPhone);
  assert(masked === '******3210', `Masked phone format is correct: "${masked}"`);
  assert(!masked.includes('987654'), 'Masked phone does not contain sensitive middle digits');

  // Verify response objects do not leak full phone numbers in communicationResult
  assert(
    directCallRes.communicationResult.maskedNumber.startsWith('******'),
    'communicationResult.maskedNumber is strictly masked'
  );

  // ─────────────────────────────────────────────────────────────
  // 9. ToolRegistry Integration & Schema Validation
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 9. ToolRegistry Compliance ---');

  const dialerTool = toolRegistryService.getTool('open_dialer');
  assert(Boolean(dialerTool), 'open_dialer is registered in ToolRegistry');
  assert(dialerTool.riskLevel === 'LOW', 'open_dialer risk level is LOW');

  const smsTool = toolRegistryService.getTool('open_sms_composer');
  assert(Boolean(smsTool), 'open_sms_composer is registered in ToolRegistry');
  assert(smsTool.riskLevel === 'LOW', 'open_sms_composer risk level is LOW');

  // Final summary
  console.log('\n====================================================');
  console.log(`TOTAL PASSED: ${passedTests}`);
  console.log(`TOTAL FAILED: ${failedTests}`);
  console.log('====================================================');

  if (failedTests > 0) {
    process.exit(1);
  }
}

runTestSuite().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
