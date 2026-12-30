/**
 * Quick HTTP cycle verification test
 */
const fetch = globalThis.fetch;

(async () => {
  try {
    console.log('--- Step 1: User says "calculator kholo" ---');
    const r1 = await fetch('http://localhost:3000/api/v1/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'calculator kholo' }),
    });
    const d1 = await r1.json();
    console.log('Step 1 status:', d1.status);
    console.log('Tool call:', d1.toolCall);

    if (d1.status !== 'REQUIRES_DEVICE_EXECUTION') {
      throw new Error(`Expected REQUIRES_DEVICE_EXECUTION but got: ${d1.status}`);
    }

    console.log('\n--- Step 2: Client returns tool execution result ---');
    const r2 = await fetch('http://localhost:3000/api/v1/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        conversationId: d1.conversationId,
        toolResult: {
          callId: d1.toolCall.callId,
          toolName: d1.toolCall.toolName,
          success: true,
          appName: 'calculator',
        },
      }),
    });
    const d2 = await r2.json();
    console.log('Step 2 status:', d2.status);
    console.log('Provider:', d2.provider, 'Model:', d2.model);
    console.log('Response text:', d2.text);

    if (d2.status === 'COMPLETED' && d2.text) {
      console.log('\n✅ SUCCESS: Full 2-step tool loop passed with natural AI response!');
    } else {
      throw new Error(`Expected COMPLETED with text response, got: ${JSON.stringify(d2)}`);
    }

    console.log('\n--- Step 3: User asks for time: "time kya ho raha hai" ---');
    const r3 = await fetch('http://localhost:3000/api/v1/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'time kya ho raha hai' }),
    });
    const d3 = await r3.json();
    console.log('Step 3 status:', d3.status);
    console.log('Tool call:', d3.toolCall);

    if (d3.status !== 'REQUIRES_DEVICE_EXECUTION' || d3.toolCall.toolName !== 'get_device_time') {
      throw new Error(`Expected get_device_time tool call, got: ${JSON.stringify(d3)}`);
    }

    console.log('\n--- Step 4: Client returns device time ---');
    const r4 = await fetch('http://localhost:3000/api/v1/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        conversationId: d3.conversationId,
        toolResult: {
          callId: d3.toolCall.callId,
          toolName: 'get_device_time',
          success: true,
          timeString: '12:45 PM',
          timezone: 'Asia/Kolkata',
          iso: new Date().toISOString(),
        },
      }),
    });
    const d4 = await r4.json();
    console.log('Step 4 status:', d4.status);
    console.log('Response text:', d4.text);

    if (d4.status === 'COMPLETED' && d4.text) {
      console.log('\n✅ ALL HTTP CYCLE TESTS PASSED PERFECTLY!');
      process.exit(0);
    } else {
      throw new Error(`Expected COMPLETED with time text response, got: ${JSON.stringify(d4)}`);
    }
  } catch (err) {
    console.error('❌ Test failed:', err.message);
    process.exit(1);
  }
})();
