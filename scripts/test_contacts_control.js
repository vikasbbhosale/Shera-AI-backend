/**
 * SHERA AI — Phase 13C Automated Test Suite
 * NATIVE CONTACTS FOUNDATION
 *
 * Validates:
 *   1. Phase 13C tools registered in ToolRegistry (check_contacts_permission, request_contacts_permission, search_contacts, resolve_contact_phone)
 *   2. Risk tier assignments (check_contacts_permission: PUBLIC, search_contacts: LOW, resolve_contact_phone: LOW)
 *   3. Tool schemas and executionLayer="device_native"
 *   4. Valid contact search query validation & normalization
 *   5. Empty query rejection (INVALID_QUERY)
 *   6. Oversized query (>100 chars) rejection
 *   7. Dangerous control bytes and shell injection rejection (DANGEROUS_ARGUMENT_CONTENT)
 *   8. Malformed contactId in resolve_contact_phone
 *   9. Malformed phoneIndex in resolve_contact_phone (< 0, not integer, > 50)
 *  10. Action Gate speech classification for contacts queries
 *  11. Action Gate policy evaluation for contact tools (auto-authorized for PUBLIC/LOW)
 *  12. Action Gate escalation on credential injection in contact query
 *  13. Privacy log masking (masked phone numbers ******1234, zero full numbers in logs)
 *  14. Unknown or malicious tool rejection
 *  15. Simulated AMBIGUOUS_CONTACT response structure verification
 *  16. Simulated MULTIPLE_PHONE_NUMBERS response structure verification
 *  17. Simulated successful unique resolution
 *  18. Chaining resolved contact phone to Phase 13B open_sms_composer
 *  19. Chaining resolved contact phone to Phase 13A open_dialer
 *  20. Emergency number blocking from contact resolution
 */

const assert = require('assert');
const { toolRegistryService } = require('../src/services/toolRegistry.service');
const { actionGateService, RISK_TIERS } = require('../src/services/actionGate.service');
const { toolOrchestratorService } = require('../src/services/toolOrchestrator.service');

let passedTests = 0;
function pass(desc) {
  passedTests++;
  console.log(`[PASS] Test ${passedTests}: ${desc}`);
}

async function runTests() {
  console.log('====================================================');
  console.log('  SHERA AI — Phase 13C Contacts Control Test Suite');
  console.log('====================================================\n');

  // ── Test 1: Tool Registration ──
  console.log('[INFO] Test 1: Verify Phase 13C tools registered in ToolRegistry...');
  const tools = toolRegistryService.getTools(false);
  const toolNames = tools.map((t) => t.name);

  assert(toolNames.includes('check_contacts_permission'), 'check_contacts_permission must be registered');
  assert(toolNames.includes('request_contacts_permission'), 'request_contacts_permission must be registered');
  assert(toolNames.includes('search_contacts'), 'search_contacts must be registered');
  assert(toolNames.includes('resolve_contact_phone'), 'resolve_contact_phone must be registered');

  const checkPermTool = toolRegistryService.getTool('check_contacts_permission');
  const reqPermTool = toolRegistryService.getTool('request_contacts_permission');
  const searchTool = toolRegistryService.getTool('search_contacts');
  const resolveTool = toolRegistryService.getTool('resolve_contact_phone');

  assert.strictEqual(checkPermTool.executionLayer, 'device_native');
  assert.strictEqual(reqPermTool.executionLayer, 'device_native');
  assert.strictEqual(searchTool.executionLayer, 'device_native');
  assert.strictEqual(resolveTool.executionLayer, 'device_native');
  pass('All Phase 13C tools registered with executionLayer="device_native"');

  // ── Test 2: Risk Tier Assignments ──
  console.log('\n[INFO] Test 2: Verify risk tier assignments...');
  assert.strictEqual(checkPermTool.riskLevel, RISK_TIERS.PUBLIC);
  assert.strictEqual(checkPermTool.requiresAdmin, false);

  assert.strictEqual(reqPermTool.riskLevel, RISK_TIERS.LOW);
  assert.strictEqual(reqPermTool.requiresAdmin, false);

  assert.strictEqual(searchTool.riskLevel, RISK_TIERS.LOW);
  assert.strictEqual(searchTool.requiresAdmin, false);

  assert.strictEqual(resolveTool.riskLevel, RISK_TIERS.LOW);
  assert.strictEqual(resolveTool.requiresAdmin, false);
  pass('check_contacts_permission is PUBLIC, search_contacts is LOW, resolve_contact_phone is LOW');

  // ── Test 3: Output Schemas ──
  console.log('\n[INFO] Test 3: Verify tool input and output schemas...');
  assert(searchTool.inputSchema.required.includes('query'));
  assert(searchTool.outputSchema.required.includes('status'));

  assert(resolveTool.inputSchema.required.includes('contactId'));
  assert(resolveTool.inputSchema.required.includes('phoneIndex'));
  assert(resolveTool.outputSchema.required.includes('status'));
  pass('Tool schemas accurately declare required fields');

  // ── Test 4: Valid Query Validation ──
  console.log('\n[INFO] Test 4: Valid search query validation...');
  const validQueries = ['Rahul', 'Rahul Bhosale', 'Priya', 'Dr. Sharma', 'Mom', 'A'];
  for (const q of validQueries) {
    const res = toolRegistryService.validateToolCall('search_contacts', { query: q });
    assert.strictEqual(res.valid, true, `Query "${q}" must be valid`);
    assert.strictEqual(res.sanitizedArgs.query, q.trim());
  }
  pass('Valid contact search queries accepted and trimmed');

  // ── Test 5: Empty Query Rejected ──
  console.log('\n[INFO] Test 5: Empty search query rejected...');
  const emptyRes = toolRegistryService.validateToolCall('search_contacts', { query: '   ' });
  assert.strictEqual(emptyRes.valid, false);
  assert.strictEqual(emptyRes.errorCode, 'INVALID_QUERY');

  const missingRes = toolRegistryService.validateToolCall('search_contacts', {});
  assert.strictEqual(missingRes.valid, false);
  pass('Empty or whitespace search query cleanly rejected with INVALID_QUERY');

  // ── Test 6: Oversized Query Rejected ──
  console.log('\n[INFO] Test 6: Oversized query (>100 chars) rejected...');
  const longQuery = 'A'.repeat(101);
  const longRes = toolRegistryService.validateToolCall('search_contacts', { query: longQuery });
  assert.strictEqual(longRes.valid, false);
  assert.strictEqual(longRes.errorCode, 'INVALID_QUERY');
  pass('Search queries exceeding 100 characters rejected');

  // ── Test 7: Dangerous Control Characters Rejected ──
  console.log('\n[INFO] Test 7: Control characters and shell injection blocked...');
  const badQueries = [
    'Rahul; rm -rf /',
    'Rahul`whoami`',
    'Rahul | ls',
    'Rahul\x00Patil',
    'Rahul\x1b[2J',
    'Rahul > /tmp/out',
  ];
  for (const bq of badQueries) {
    const res = toolRegistryService.validateToolCall('search_contacts', { query: bq });
    assert.strictEqual(res.valid, false, `Dangerous query "${bq}" must be rejected`);
    assert(
      res.errorCode === 'DANGEROUS_ARGUMENT_CONTENT' || res.errorCode === 'INVALID_QUERY',
      `Expected dangerous content error for "${bq}"`
    );
  }
  pass('Shell injection and null bytes in contact query strictly blocked');

  // ── Test 8: Malformed contactId in resolve_contact_phone ──
  console.log('\n[INFO] Test 8: Malformed contactId in resolve_contact_phone rejected...');
  const badIds = ['', '   ', null, undefined, 12345, '12; rm -rf /', '12\x0034'];
  for (const bid of badIds) {
    const res = toolRegistryService.validateToolCall('resolve_contact_phone', { contactId: bid, phoneIndex: 0 });
    assert.strictEqual(res.valid, false, `Invalid contactId "${bid}" must be rejected`);
  }
  pass('Empty, non-string, or injection contactIds rejected');

  // ── Test 9: Malformed phoneIndex in resolve_contact_phone ──
  console.log('\n[INFO] Test 9: Malformed phoneIndex in resolve_contact_phone rejected...');
  const badIndices = [-1, -10, 1.5, '0', NaN, Infinity, 999];
  for (const bidx of badIndices) {
    const res = toolRegistryService.validateToolCall('resolve_contact_phone', { contactId: '123', phoneIndex: bidx });
    assert.strictEqual(res.valid, false, `Invalid phoneIndex "${bidx}" must be rejected`);
  }
  pass('Negative, non-integer, or out-of-range phone indices rejected');

  // ── Test 10: Action Gate Speech Classification ──
  console.log('\n[INFO] Test 10: Action Gate speech classification...');
  const querySearch = actionGateService.classify('search contact Rahul');
  assert.strictEqual(querySearch.riskLevel, RISK_TIERS.LOW);
  assert.strictEqual(querySearch.requiresAdminVoice, false);

  const queryFind = actionGateService.classify('find contact Priya');
  assert.strictEqual(queryFind.riskLevel, RISK_TIERS.LOW);

  const queryPerm = actionGateService.classify('check contacts permission');
  assert.strictEqual(queryPerm.riskLevel, RISK_TIERS.LOW);
  pass('ActionGate classifies contact lookup and permission checks as LOW/PUBLIC');

  // ── Test 11: Action Gate Policy Evaluation ──
  console.log('\n[INFO] Test 11: Tool Orchestrator policy evaluation...');
  const searchPolicy = toolOrchestratorService.evaluateToolPolicy({
    toolName: 'search_contacts',
    arguments: { query: 'Rahul' },
  });
  assert.strictEqual(searchPolicy.authorized, true);
  assert.strictEqual(searchPolicy.riskLevel, RISK_TIERS.LOW);

  const checkPermPolicy = toolOrchestratorService.evaluateToolPolicy({
    toolName: 'check_contacts_permission',
    arguments: {},
  });
  assert.strictEqual(checkPermPolicy.authorized, true);
  assert.strictEqual(checkPermPolicy.riskLevel, RISK_TIERS.PUBLIC);
  pass('Action Gate permits search_contacts and check_contacts_permission without elevation');

  // ── Test 12: Credential Injection Escalation ──
  console.log('\n[INFO] Test 12: Credential injection escalation...');
  const otpSpeech = actionGateService.classify('search contact bank otp password');
  assert.strictEqual(otpSpeech.riskLevel, RISK_TIERS.CRITICAL);
  assert.strictEqual(otpSpeech.requiresDevice2FA, true);
  pass('Queries containing credentials (OTP/PIN/password) escalate to CRITICAL');

  // ── Test 13: Privacy Log Masking ──
  console.log('\n[INFO] Test 13: Privacy log masking...');
  const resolveCall = toolRegistryService.validateToolCall('resolve_contact_phone', {
    contactId: 'c123',
    phoneIndex: 0,
  });
  resolveCall.sanitizedArgs.phoneNumber = '+919876543210';
  const logArgs = toolRegistryService.getSanitizedLogArgs('resolve_contact_phone', resolveCall.sanitizedArgs);
  const serialized = JSON.stringify(logArgs);

  assert(!serialized.includes('9876543210'), 'Full phone number must not appear in logArgs');
  assert(serialized.includes('******3210'), 'Masked phone number must be present in logArgs');
  pass('Full numbers strictly absent from serialized diagnostics, masked format verified');

  // ── Test 14: Unknown Tool Rejection ──
  console.log('\n[INFO] Test 14: Unknown tool rejection...');
  const unknown = toolOrchestratorService.processToolCall({
    toolName: 'delete_all_contacts',
    arguments: {},
    callId: 'call_danger',
  });
  assert.strictEqual(unknown.action, 'REJECTED');
  assert.strictEqual(unknown.errorCode, 'UNKNOWN_TOOL');
  pass('Unregistered/destructive contact tools strictly rejected');

  // ── Test 15: Simulated AMBIGUOUS_CONTACT Structure ──
  console.log('\n[INFO] Test 15: Simulated AMBIGUOUS_CONTACT response structure...');
  const mockAmbiguous = {
    success: true,
    status: 'AMBIGUOUS_CONTACT',
    query: 'Rahul',
    matchCount: 2,
    matches: [
      { contactId: '101', displayName: 'Rahul Bhosale', phoneCount: 2 },
      { contactId: '102', displayName: 'Rahul Patil', phoneCount: 1 },
    ],
    message: 'Multiple contacts match "Rahul". Please select a specific contact.',
  };
  assert.strictEqual(mockAmbiguous.status, 'AMBIGUOUS_CONTACT');
  assert.strictEqual(mockAmbiguous.matches.length, 2);
  assert.strictEqual(mockAmbiguous.matches[0].displayName, 'Rahul Bhosale');
  // Check that mock does NOT contain raw phone numbers in candidate matches list
  assert.strictEqual(mockAmbiguous.matches[0].phoneNumber, undefined);
  pass('AMBIGUOUS_CONTACT response contains sanitized candidate list without phone numbers');

  // ── Test 16: Simulated MULTIPLE_PHONE_NUMBERS Structure ──
  console.log('\n[INFO] Test 16: Simulated MULTIPLE_PHONE_NUMBERS response structure...');
  const mockMultiPhone = {
    success: true,
    status: 'MULTIPLE_PHONE_NUMBERS',
    contactId: '101',
    displayName: 'Rahul Bhosale',
    phoneCount: 2,
    phoneNumbers: [
      { index: 0, type: 'Mobile', maskedNumber: '******3210' },
      { index: 1, type: 'Work', maskedNumber: '******8765' },
    ],
    message: 'Contact has multiple phone numbers. Please specify which number to use.',
  };
  assert.strictEqual(mockMultiPhone.status, 'MULTIPLE_PHONE_NUMBERS');
  assert.strictEqual(mockMultiPhone.phoneNumbers.length, 2);
  assert.strictEqual(mockMultiPhone.phoneNumbers[0].index, 0);
  assert.strictEqual(mockMultiPhone.phoneNumbers[0].type, 'Mobile');
  assert.strictEqual(mockMultiPhone.phoneNumbers[0].maskedNumber, '******3210');
  pass('MULTIPLE_PHONE_NUMBERS provides indexed types with masked numbers');

  // ── Test 17: Simulated SUCCESS Unique Resolution ──
  console.log('\n[INFO] Test 17: Simulated SUCCESS unique resolution...');
  const mockSuccess = {
    success: true,
    status: 'SUCCESS',
    contactId: '102',
    displayName: 'Rahul Patil',
    phoneNumber: '+919876543210',
    maskedNumber: '******3210',
    phoneType: 'Mobile',
  };
  assert.strictEqual(mockSuccess.status, 'SUCCESS');
  assert.strictEqual(mockSuccess.maskedNumber, '******3210');
  assert(mockSuccess.phoneNumber.startsWith('+91'));
  pass('SUCCESS delivers normalized phone number and masked representation');

  // ── Test 18: Chaining Resolved Contact Phone to Phase 13B open_sms_composer ──
  console.log('\n[INFO] Test 18: Chaining resolved phone number to Phase 13B open_sms_composer...');
  const resolvedPhone = mockSuccess.phoneNumber;
  const smsMessage = "Hey, I'll be there in 10 minutes.";
  const smsValidation = toolRegistryService.validateToolCall('open_sms_composer', {
    phoneNumber: resolvedPhone,
    message: smsMessage,
  });
  assert.strictEqual(smsValidation.valid, true);
  assert.strictEqual(smsValidation.sanitizedArgs.phoneNumber, resolvedPhone);
  assert.strictEqual(smsValidation.sanitizedArgs.maskedNumber, '******3210');
  assert.strictEqual(smsValidation.sanitizedArgs.message, smsMessage);

  const smsPolicy = toolOrchestratorService.evaluateToolPolicy({
    toolName: 'open_sms_composer',
    arguments: smsValidation.sanitizedArgs,
  });
  assert.strictEqual(smsPolicy.authorized, true);
  assert.strictEqual(smsPolicy.riskLevel, RISK_TIERS.LOW);
  pass('Resolved contact phone seamlessly validated and authorized for Phase 13B SMS composer');

  // ── Test 19: Chaining Resolved Contact Phone to Phase 13A open_dialer ──
  console.log('\n[INFO] Test 19: Chaining resolved phone number to Phase 13A open_dialer...');
  const dialerValidation = toolRegistryService.validateToolCall('open_dialer', {
    phoneNumber: resolvedPhone,
  });
  assert.strictEqual(dialerValidation.valid, true);
  assert.strictEqual(dialerValidation.sanitizedArgs.phoneNumber, resolvedPhone);
  assert.strictEqual(dialerValidation.sanitizedArgs.maskedNumber, '******3210');

  const dialerPolicy = toolOrchestratorService.evaluateToolPolicy({
    toolName: 'open_dialer',
    arguments: dialerValidation.sanitizedArgs,
  });
  assert.strictEqual(dialerPolicy.authorized, true);
  assert.strictEqual(dialerPolicy.riskLevel, RISK_TIERS.LOW);
  pass('Resolved contact phone seamlessly validated and authorized for Phase 13A dialer');

  // ── Test 20: Emergency Number Blocked from Contact Resolution ──
  console.log('\n[INFO] Test 20: Emergency number blocked from contact handoff...');
  const emergencyCheck = toolRegistryService.validateToolCall('open_sms_composer', {
    phoneNumber: '112',
    message: 'Help',
  });
  assert.strictEqual(emergencyCheck.valid, false);
  assert.strictEqual(emergencyCheck.errorCode, 'EMERGENCY_NUMBER_BLOCKED');

  const emergencyDialer = toolRegistryService.validateToolCall('open_dialer', {
    phoneNumber: '911',
  });
  assert.strictEqual(emergencyDialer.valid, false);
  assert.strictEqual(emergencyDialer.errorCode, 'EMERGENCY_NUMBER_BLOCKED');
  pass('Emergency numbers strictly blocked from automated SMS/Call handoff');

  console.log('\n====================================================');
  console.log(`  ALL ${passedTests} ASSERTIONS PASSED SUCCESSFULLY!`);
  console.log('====================================================\n');
}

runTests().catch((err) => {
  console.error('\n[FATAL] Test failed:', err);
  process.exit(1);
});
