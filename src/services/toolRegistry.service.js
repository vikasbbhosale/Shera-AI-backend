/**
 * SHERA AI — Centralized Tool Registry & Safe Validation Service
 *
 * Single source of truth for all tools available to the Shera AI assistant.
 * All tool metadata, schemas, risk levels, and execution policies are declared here.
 *
 * CRITICAL SECURITY RULES:
 *   - The LLM NEVER directly executes a tool.
 *   - All tool arguments must pass strict validation against input schemas.
 *   - No arbitrary shell commands, ADB commands, or root execution allowed.
 *   - High/Critical actions are strictly gated by the Action Gate.
 *   - All execution results must come from real native execution.
 */

const { RISK_TIERS } = require('./actionGate.service');
const logger = require('../utils/logger');

/**
 * Allowlist of supported apps for the `open_app` tool.
 * Resolves natural language aliases to canonical app targets.
 */
const APP_ALLOWLIST = {
  calculator: {
    canonicalName: 'calculator',
    displayName: 'Calculator',
    aliases: ['calculator', 'calc', 'cal', 'hisab', 'calculator kholo', 'calculator app'],
    defaultPackageCandidates: [
      'com.google.android.calculator',
      'com.coloros.calculator',
      'com.oplus.calculator',
      'com.sec.android.app.popupcalculator',
      'com.oneplus.calculator',
      'com.miui.calculator',
      'com.android.calculator2',
    ],
  },
  clock: {
    canonicalName: 'clock',
    displayName: 'Clock / Alarm',
    aliases: ['clock', 'alarm', 'timer', 'stopwatch', 'ghadi'],
    defaultPackageCandidates: [
      'com.google.android.deskclock',
      'com.coloros.alarm',
      'com.oplus.alarm',
      'com.sec.android.app.clockpackage',
      'com.android.deskclock',
    ],
  },
  calendar: {
    canonicalName: 'calendar',
    displayName: 'Calendar',
    aliases: ['calendar', 'calender', 'tarikh'],
    defaultPackageCandidates: [
      'com.google.android.calendar',
      'com.android.calendar',
    ],
  },
  settings: {
    canonicalName: 'settings',
    displayName: 'Settings',
    aliases: ['settings', 'setting'],
    defaultPackageCandidates: [
      'com.android.settings',
    ],
  },
  camera: {
    canonicalName: 'camera',
    displayName: 'Camera',
    aliases: ['camera', 'cam', 'photo'],
    defaultPackageCandidates: [
      'com.google.android.GoogleCamera',
      'com.oppo.camera',
      'com.oplus.camera',
      'com.android.camera',
      'com.sec.android.app.camera',
    ],
  },
  browser: {
    canonicalName: 'browser',
    displayName: 'Chrome / Browser',
    aliases: ['browser', 'chrome', 'google chrome', 'internet'],
    defaultPackageCandidates: [
      'com.android.chrome',
    ],
  },
};

/**
 * All allowed Android package names for direct package specification.
 */
const ALLOWED_PACKAGE_NAMES = new Set(
  Object.values(APP_ALLOWLIST).flatMap((app) => app.defaultPackageCandidates)
);

/**
 * Initial 5 Safe Low-Risk Tools
 */
const TOOLS = {
  get_device_time: {
    name: 'get_device_time',
    description: 'Get the current local time, date, day of week, and timezone from the device.',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        formattedTime: { type: 'string' },
        iso: { type: 'string' },
        timeZone: { type: 'string' },
        timestamp: { type: 'number' },
      },
      required: ['formattedTime', 'iso', 'timeZone', 'timestamp'],
    },
    riskLevel: RISK_TIERS.PUBLIC,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  get_device_info: {
    name: 'get_device_info',
    description: 'Get non-sensitive device hardware, Android OS version, manufacturer, and model information.',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        androidVersion: { type: 'string' },
        sdkVersion: { type: 'number' },
        manufacturer: { type: 'string' },
        model: { type: 'string' },
        appVersion: { type: 'string' },
        packageName: { type: 'string' },
        isPhysicalDevice: { type: 'boolean' },
      },
      required: ['androidVersion', 'sdkVersion', 'manufacturer', 'model', 'isPhysicalDevice'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  open_app: {
    name: 'open_app',
    description: 'Open a safe allowlisted application on the user Android phone such as calculator, clock, calendar, or settings.',
    inputSchema: {
      type: 'object',
      properties: {
        app: {
          type: 'string',
          description: 'The app name or alias to open. Supported: calculator, clock, calendar, settings, camera, browser.',
        },
        packageName: {
          type: 'string',
          description: 'Optional explicit Android package name if known and strictly allowlisted.',
        },
      },
      required: ['app'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        app: { type: 'string' },
        packageName: { type: 'string' },
        status: { type: 'string' },
      },
      required: ['app', 'status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 7000,
    enabled: true,
  },

  go_home: {
    name: 'go_home',
    description: 'Navigate to the Android home screen, minimizing the current application.',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string' },
        status: { type: 'string' },
      },
      required: ['action', 'status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  go_back: {
    name: 'go_back',
    description: 'Trigger the Android back navigation action to return to the previous screen.',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string' },
        status: { type: 'string' },
      },
      required: ['action', 'status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  // ──────────────────────────────────────────────────────────
  // PHASE 11A: ACCESSIBILITY SERVICE FOUNDATION (EXPERIMENTAL)
  // ──────────────────────────────────────────────────────────

  inspect_current_screen: {
    name: 'inspect_current_screen',
    description: 'Inspect the visible UI structure and interactive elements of the active screen on the user Android phone (read-only).',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        packageName: { type: 'string' },
        nodeCount: { type: 'number' },
        nodes: { type: 'array' },
      },
      required: ['packageName', 'nodeCount'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'accessibility_service',
    timeout: 6000,
    enabled: true,
    experimental: true,
  },

  tap_ui_element: {
    name: 'tap_ui_element',
    description: 'Tap a visible button or interactive UI element on the active screen by target identifier or text label.',
    inputSchema: {
      type: 'object',
      properties: {
        target: {
          type: 'string',
          description: 'The text label, resource ID, or description of the button/element to tap.',
        },
        targetId: {
          type: 'string',
          description: 'Optional resource view ID of the element.',
        },
      },
      required: ['target'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string' },
        packageName: { type: 'string' },
        status: { type: 'string' },
      },
      required: ['action', 'status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'accessibility_service',
    timeout: 6000,
    enabled: true,
    experimental: true,
  },

  type_text: {
    name: 'type_text',
    description: 'Type text into a focused or selected input field on the active screen.',
    inputSchema: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
          description: 'The text content to enter into the field.',
        },
        target: {
          type: 'string',
          description: 'Optional label or view ID of the input field.',
        },
      },
      required: ['text'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string' },
        packageName: { type: 'string' },
        status: { type: 'string' },
      },
      required: ['action', 'status'],
    },
    riskLevel: RISK_TIERS.LOW, // Escalated to HIGH if entering sensitive data
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'accessibility_service',
    timeout: 6000,
    enabled: true,
    experimental: true,
  },

  scroll_screen: {
    name: 'scroll_screen',
    description: 'Scroll the active window up, down, forward, or backward on the user Android phone.',
    inputSchema: {
      type: 'object',
      properties: {
        direction: {
          type: 'string',
          description: 'Scroll direction: forward, backward, up, or down.',
          enum: ['forward', 'backward', 'up', 'down'],
        },
      },
      required: ['direction'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string' },
        packageName: { type: 'string' },
        status: { type: 'string' },
      },
      required: ['action', 'status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'accessibility_service',
    timeout: 6000,
    enabled: true,
    experimental: true,
  },

  // ──────────────────────────────────────────────────────────
  // PHASE 12: NATIVE ANDROID PHONE CONTROL FOUNDATION
  // ──────────────────────────────────────────────────────────

  get_battery_status: {
    name: 'get_battery_status',
    description: 'Get the current battery level percentage, charging status, power source, and health of the device.',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        level: { type: 'number' },
        charging: { type: 'boolean' },
        batteryStatus: { type: 'string' },
        plugged: { type: 'string' },
      },
      required: ['level', 'charging', 'batteryStatus'],
    },
    riskLevel: RISK_TIERS.PUBLIC,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  set_flashlight: {
    name: 'set_flashlight',
    description: 'Turn the phone camera flashlight (torch) on or off.',
    inputSchema: {
      type: 'object',
      properties: {
        enabled: {
          type: 'boolean',
          description: 'True to turn on flashlight, false to turn off.',
        },
      },
      required: ['enabled'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        enabled: { type: 'boolean' },
        status: { type: 'string' },
      },
      required: ['enabled', 'status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  get_flashlight_state: {
    name: 'get_flashlight_state',
    description: 'Get the current state of the camera flashlight (torch).',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        enabled: { type: 'boolean' },
      },
      required: ['enabled'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  set_volume: {
    name: 'set_volume',
    description: 'Set the device volume level (0 to 100 percent) for media, ring, alarm, or notification stream.',
    inputSchema: {
      type: 'object',
      properties: {
        stream: {
          type: 'string',
          description: 'Audio stream: media, ring, alarm, or notification.',
          enum: ['media', 'ring', 'alarm', 'notification'],
        },
        level: {
          type: 'number',
          description: 'Volume level percentage from 0 to 100.',
        },
      },
      required: ['level'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        stream: { type: 'string' },
        level: { type: 'number' },
        volumeIndex: { type: 'number' },
        maxIndex: { type: 'number' },
      },
      required: ['stream', 'level'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  get_volume: {
    name: 'get_volume',
    description: 'Get the current volume level percentage for media, ring, alarm, or notification stream.',
    inputSchema: {
      type: 'object',
      properties: {
        stream: {
          type: 'string',
          description: 'Audio stream: media, ring, alarm, or notification (default: media).',
          enum: ['media', 'ring', 'alarm', 'notification'],
        },
      },
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        stream: { type: 'string' },
        level: { type: 'number' },
        volumeIndex: { type: 'number' },
        maxIndex: { type: 'number' },
      },
      required: ['stream', 'level'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  media_play: {
    name: 'media_play',
    description: 'Resume or start media playback on the device.',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string' },
        status: { type: 'string' },
      },
      required: ['action', 'status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  media_pause: {
    name: 'media_pause',
    description: 'Pause the currently playing media or music on the device.',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string' },
        status: { type: 'string' },
      },
      required: ['action', 'status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  media_next: {
    name: 'media_next',
    description: 'Skip to the next media track on the device.',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string' },
        status: { type: 'string' },
      },
      required: ['action', 'status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  media_previous: {
    name: 'media_previous',
    description: 'Skip to the previous media track on the device.',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string' },
        status: { type: 'string' },
      },
      required: ['action', 'status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  create_alarm: {
    name: 'create_alarm',
    description: 'Set a native Android alarm at a specific hour (0-23) and minute (0-59).',
    inputSchema: {
      type: 'object',
      properties: {
        hour: {
          type: 'number',
          description: 'Hour of the alarm (0 to 23).',
        },
        minute: {
          type: 'number',
          description: 'Minute of the alarm (0 to 59).',
        },
        label: {
          type: 'string',
          description: 'Optional label or message for the alarm.',
        },
      },
      required: ['hour', 'minute'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        alarmId: { type: 'string' },
        hour: { type: 'number' },
        minute: { type: 'number' },
        status: { type: 'string' },
      },
      required: ['hour', 'minute', 'status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 6000,
    enabled: true,
  },

  list_shera_created_alarms: {
    name: 'list_shera_created_alarms',
    description: 'List alarms specifically created by Shera AI on this device.',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        alarms: { type: 'array' },
        count: { type: 'number' },
      },
      required: ['alarms', 'count'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  create_timer: {
    name: 'create_timer',
    description: 'Set a countdown timer on the device using native Android Clock app.',
    inputSchema: {
      type: 'object',
      properties: {
        durationSeconds: {
          type: 'number',
          description: 'Timer duration in seconds (positive integer).',
        },
        label: {
          type: 'string',
          description: 'Optional label for the timer.',
        },
      },
      required: ['durationSeconds'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        durationSeconds: { type: 'number' },
        label: { type: 'string' },
        status: { type: 'string' },
      },
      required: ['durationSeconds', 'status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 6000,
    enabled: true,
  },

  open_system_settings: {
    name: 'open_system_settings',
    description: 'Open a specific system settings screen on Android (wifi, bluetooth, sound, display, accessibility, app, main).',
    inputSchema: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          description: 'Settings category: wifi, bluetooth, sound, display, accessibility, app, or main.',
          enum: ['wifi', 'bluetooth', 'sound', 'display', 'accessibility', 'app', 'main'],
        },
      },
      required: ['type'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        type: { type: 'string' },
        status: { type: 'string' },
      },
      required: ['type', 'status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  open_wifi_settings: {
    name: 'open_wifi_settings',
    description: 'Open Android Wi-Fi settings screen.',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        type: { type: 'string' },
        status: { type: 'string' },
      },
      required: ['type', 'status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  open_bluetooth_settings: {
    name: 'open_bluetooth_settings',
    description: 'Open Android Bluetooth settings screen.',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        type: { type: 'string' },
        status: { type: 'string' },
      },
      required: ['type', 'status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  open_sound_settings: {
    name: 'open_sound_settings',
    description: 'Open Android Sound & Vibration settings screen.',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        type: { type: 'string' },
        status: { type: 'string' },
      },
      required: ['type', 'status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  open_display_settings: {
    name: 'open_display_settings',
    description: 'Open Android Display & Brightness settings screen.',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        type: { type: 'string' },
        status: { type: 'string' },
      },
      required: ['type', 'status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  open_accessibility_settings: {
    name: 'open_accessibility_settings',
    description: 'Open Android Accessibility settings screen.',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        type: { type: 'string' },
        status: { type: 'string' },
      },
      required: ['type', 'status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  open_app_settings: {
    name: 'open_app_settings',
    description: 'Open Shera AI App Details and Permissions settings screen.',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        type: { type: 'string' },
        status: { type: 'string' },
      },
      required: ['type', 'status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  get_telephony_capability: {
    name: 'get_telephony_capability',
    description: 'Check hardware telephony radio, system dialer availability, and call permissions on the device.',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        telephonyAvailable: { type: 'boolean' },
        dialerAvailable: { type: 'boolean' },
        hasCallPermission: { type: 'boolean' },
        carrier: { type: 'string' },
      },
      required: ['telephonyAvailable', 'dialerAvailable'],
    },
    riskLevel: RISK_TIERS.PUBLIC,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  open_dialer: {
    name: 'open_dialer',
    description: 'Open the native phone dialer with a validated phone number pre-filled. Requires zero permissions and prompts user to tap Call.',
    inputSchema: {
      type: 'object',
      properties: {
        phoneNumber: {
          type: 'string',
          description: 'The phone number to pre-fill in the dialer (e.g. +919876543210).',
        },
      },
      required: ['phoneNumber'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        action: { type: 'string' },
        status: { type: 'string' },
        maskedNumber: { type: 'string' },
      },
      required: ['status', 'maskedNumber'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  start_phone_call: {
    name: 'start_phone_call',
    description: 'Directly initiate a phone call to a validated number using Android telephony. Requires user CALL_PHONE permission and Admin Voice verification.',
    inputSchema: {
      type: 'object',
      properties: {
        phoneNumber: {
          type: 'string',
          description: 'The phone number to call (e.g. +919876543210).',
        },
      },
      required: ['phoneNumber'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        action: { type: 'string' },
        status: { type: 'string' },
        maskedNumber: { type: 'string' },
      },
      required: ['status', 'maskedNumber'],
    },
    riskLevel: RISK_TIERS.HIGH,
    requiresAdmin: true,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 6000,
    enabled: true,
  },

  // ── Phase 13B: Native SMS Control Tools ──
  get_sms_capability: {
    name: 'get_sms_capability',
    description: 'Check device SMS hardware presence, default SMS handler availability, and carrier information.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        telephonyAvailable: { type: 'boolean' },
        smsCapable: { type: 'boolean' },
        defaultSmsHandlerAvailable: { type: 'boolean' },
        directSendSupported: { type: 'boolean' },
        directSendStatus: { type: 'string' },
        carrier: { type: 'string' },
      },
      required: ['telephonyAvailable', 'smsCapable', 'defaultSmsHandlerAvailable'],
    },
    riskLevel: RISK_TIERS.PUBLIC,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  open_sms_composer: {
    name: 'open_sms_composer',
    description: 'Open the native system SMS application with recipient phone number and message body pre-filled via Intent.ACTION_SENDTO. Requires zero permissions and user explicitly sends.',
    inputSchema: {
      type: 'object',
      properties: {
        phoneNumber: {
          type: 'string',
          description: 'The recipient phone number (e.g. +919876543210).',
        },
        message: {
          type: 'string',
          description: 'The SMS text message body to pre-fill in the composer.',
        },
      },
      required: ['phoneNumber', 'message'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        action: { type: 'string' },
        status: { type: 'string' },
        maskedNumber: { type: 'string' },
        messageLength: { type: 'number' },
      },
      required: ['status', 'maskedNumber'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  draft_sms: {
    name: 'draft_sms',
    description: 'Validate recipient and message text for an SMS draft without launching the composer.',
    inputSchema: {
      type: 'object',
      properties: {
        phoneNumber: {
          type: 'string',
          description: 'The recipient phone number (e.g. +919876543210).',
        },
        message: {
          type: 'string',
          description: 'The SMS text message body to draft.',
        },
      },
      required: ['phoneNumber', 'message'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        action: { type: 'string' },
        status: { type: 'string' },
        maskedNumber: { type: 'string' },
        messageLength: { type: 'number' },
      },
      required: ['status', 'maskedNumber'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  send_sms: {
    name: 'send_sms',
    description: 'Directly send an SMS text message to a validated recipient. Reports DIRECT_SMS_SEND_UNAVAILABLE if background SMS sending is restricted.',
    inputSchema: {
      type: 'object',
      properties: {
        phoneNumber: {
          type: 'string',
          description: 'The recipient phone number (e.g. +919876543210).',
        },
        message: {
          type: 'string',
          description: 'The SMS text message body to send.',
        },
      },
      required: ['phoneNumber', 'message'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        action: { type: 'string' },
        status: { type: 'string' },
        maskedNumber: { type: 'string' },
        messageLength: { type: 'number' },
        errorCode: { type: 'string' },
        errorMessage: { type: 'string' },
      },
      required: ['status', 'maskedNumber'],
    },
    riskLevel: RISK_TIERS.HIGH,
    requiresAdmin: true,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 6000,
    enabled: true,
  },

  // ── Phase 13C: Native Contacts Control Tools ──
  check_contacts_permission: {
    name: 'check_contacts_permission',
    description: 'Check whether the device has granted READ_CONTACTS permission for on-device contact search.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        permissionState: { type: 'string' },
        hasPermission: { type: 'boolean' },
      },
      required: ['permissionState', 'hasPermission'],
    },
    riskLevel: RISK_TIERS.PUBLIC,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  request_contacts_permission: {
    name: 'request_contacts_permission',
    description: 'Request runtime READ_CONTACTS permission via Android system dialog. Should only be called when contact lookup is explicitly needed.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        permissionState: { type: 'string' },
        hasPermission: { type: 'boolean' },
      },
      required: ['permissionState', 'hasPermission'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 15000,
    enabled: true,
  },

  search_contacts: {
    name: 'search_contacts',
    description: 'Search device contacts locally by name or partial name. Returns matching contacts, handles ambiguity, and detects multiple phone numbers without silently picking one.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Contact name or search term to look up (e.g. "Rahul").',
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        status: { type: 'string' },
        query: { type: 'string' },
        matchCount: { type: 'number' },
        matches: { type: 'array' },
        contactId: { type: 'string' },
        displayName: { type: 'string' },
        phoneNumber: { type: 'string' },
        maskedNumber: { type: 'string' },
        phoneType: { type: 'string' },
        phoneNumbers: { type: 'array' },
      },
      required: ['status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  resolve_contact_phone: {
    name: 'resolve_contact_phone',
    description: 'Resolve a specific phone number index for a contact that has multiple phone numbers (e.g., Mobile vs Work vs Home).',
    inputSchema: {
      type: 'object',
      properties: {
        contactId: {
          type: 'string',
          description: 'The contact ID from ContactsContract.',
        },
        phoneIndex: {
          type: 'integer',
          description: 'The 0-based index of the phone number to select.',
        },
      },
      required: ['contactId', 'phoneIndex'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        status: { type: 'string' },
        contactId: { type: 'string' },
        displayName: { type: 'string' },
        phoneNumber: { type: 'string' },
        maskedNumber: { type: 'string' },
        phoneType: { type: 'string' },
        phoneIndex: { type: 'number' },
      },
      required: ['status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  // ── Phase 14D: Proactive Reminders & Personal Tasks ──
  create_reminder: {
    name: 'create_reminder',
    description: 'Create and schedule a local reminder on the device with timezone-aware ISO timestamp and optional daily recurrence.',
    inputSchema: {
      type: 'object',
      properties: {
        title: {
          type: 'string',
          description: 'Short reminder title (e.g. "Drink water", "Study").',
        },
        description: {
          type: 'string',
          description: 'Optional reminder notes.',
        },
        scheduledAt: {
          type: 'string',
          description: 'Future ISO 8601 date-time string for reminder delivery.',
        },
        timezone: {
          type: 'string',
          description: 'IANA timezone identifier (e.g. "Asia/Kolkata"). Defaults to device timezone.',
        },
        recurrence: {
          type: 'string',
          description: 'Recurrence pattern: NONE, DAILY, WEEKLY, MONTHLY, or CUSTOM.',
          enum: ['NONE', 'DAILY', 'WEEKLY', 'MONTHLY', 'CUSTOM'],
        },
        recurrenceIntervalDays: {
          type: 'number',
          description: 'Optional interval in days when recurrence is CUSTOM (1..365).',
        },
        notificationEnabled: {
          type: 'boolean',
          description: 'Whether to deliver a notification when the reminder fires.',
        },
      },
      required: ['title', 'scheduledAt'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        reminderId: { type: 'string' },
        title: { type: 'string' },
        scheduledAt: { type: 'string' },
        timezone: { type: 'string' },
        status: { type: 'string' },
        schedulingMode: { type: 'string' },
      },
      required: ['reminderId', 'title', 'scheduledAt', 'status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 6000,
    enabled: true,
  },

  list_reminders: {
    name: 'list_reminders',
    description: 'List locally stored reminders, optionally filtered by status (SCHEDULED, TRIGGERED, COMPLETED, CANCELLED, SNOOZED).',
    inputSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          description: 'Optional status filter.',
          enum: ['SCHEDULED', 'TRIGGERED', 'COMPLETED', 'CANCELLED', 'SNOOZED'],
        },
      },
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        count: { type: 'number' },
        reminders: { type: 'array' },
      },
      required: ['count', 'reminders'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  update_reminder: {
    name: 'update_reminder',
    description: 'Update an existing local reminder title, description, scheduledAt, timezone, or recurrence.',
    inputSchema: {
      type: 'object',
      properties: {
        reminderId: { type: 'string', description: 'Reminder ID to update.' },
        title: { type: 'string', description: 'Updated title.' },
        description: { type: 'string', description: 'Updated description.' },
        scheduledAt: { type: 'string', description: 'Updated ISO 8601 timestamp.' },
        timezone: { type: 'string', description: 'IANA timezone identifier.' },
        recurrence: { type: 'string', enum: ['NONE', 'DAILY', 'WEEKLY', 'MONTHLY', 'CUSTOM'] },
        recurrenceIntervalDays: { type: 'number', description: 'Optional interval in days when recurrence is CUSTOM.' },
        notificationEnabled: { type: 'boolean' },
      },
      required: ['reminderId'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        reminderId: { type: 'string' },
        status: { type: 'string' },
      },
      required: ['reminderId', 'status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 6000,
    enabled: true,
  },

  cancel_reminder: {
    name: 'cancel_reminder',
    description: 'Cancel an individual scheduled reminder by reminderId or matching title.',
    inputSchema: {
      type: 'object',
      properties: {
        reminderId: { type: 'string', description: 'Exact reminder ID to cancel.' },
        title: { type: 'string', description: 'Title keyword if reminderId is not known.' },
      },
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        reminderId: { type: 'string' },
        status: { type: 'string' },
      },
      required: ['status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  complete_reminder: {
    name: 'complete_reminder',
    description: 'Mark an individual reminder as completed.',
    inputSchema: {
      type: 'object',
      properties: {
        reminderId: { type: 'string', description: 'Reminder ID to complete.' },
        title: { type: 'string', description: 'Title keyword if reminderId is not known.' },
      },
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        reminderId: { type: 'string' },
        status: { type: 'string' },
      },
      required: ['status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  snooze_reminder: {
    name: 'snooze_reminder',
    description: 'Snooze an active or triggered reminder by a specified number of minutes.',
    inputSchema: {
      type: 'object',
      properties: {
        reminderId: { type: 'string', description: 'Reminder ID to snooze.' },
        title: { type: 'string', description: 'Title keyword if reminderId is not known.' },
        snoozeMinutes: { type: 'integer', description: 'Minutes to snooze (1-1440).' },
      },
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        reminderId: { type: 'string' },
        scheduledAt: { type: 'string' },
        status: { type: 'string' },
      },
      required: ['status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  create_task: {
    name: 'create_task',
    description: 'Create a personal task stored locally on the device.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Task title.' },
        description: { type: 'string', description: 'Optional task notes.' },
        priority: {
          type: 'string',
          description: 'Task priority: LOW, MEDIUM, HIGH, or URGENT.',
          enum: ['LOW', 'MEDIUM', 'HIGH', 'URGENT'],
        },
        category: {
          type: 'string',
          description: 'Task category.',
          enum: ['PERSONAL', 'STUDY', 'WORK', 'HEALTH', 'MEETING', 'OTHER'],
        },
        recurrence: {
          type: 'string',
          description: 'Optional recurring task schedule.',
          enum: ['NONE', 'DAILY', 'WEEKLY', 'MONTHLY', 'CUSTOM'],
        },
        dueDate: { type: 'string', description: 'Optional ISO 8601 due date.' },
      },
      required: ['title'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string' },
        title: { type: 'string' },
        status: { type: 'string' },
        priority: { type: 'string' },
      },
      required: ['taskId', 'title', 'status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  list_tasks: {
    name: 'list_tasks',
    description: 'List locally stored personal tasks, optionally filtered by status.',
    inputSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          description: 'Optional status filter: PENDING, IN_PROGRESS, COMPLETED, CANCELLED.',
          enum: ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'],
        },
      },
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        count: { type: 'number' },
        tasks: { type: 'array' },
      },
      required: ['count', 'tasks'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  update_task: {
    name: 'update_task',
    description: 'Update an existing local task title, description, priority, dueDate, or status.',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: 'Task ID to update.' },
        title: { type: 'string' },
        description: { type: 'string' },
        priority: { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] },
        category: { type: 'string', enum: ['PERSONAL', 'STUDY', 'WORK', 'HEALTH', 'MEETING', 'OTHER'] },
        recurrence: { type: 'string', enum: ['NONE', 'DAILY', 'WEEKLY', 'MONTHLY', 'CUSTOM'] },
        dueDate: { type: 'string' },
        status: { type: 'string', enum: ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] },
      },
      required: ['taskId'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string' },
        status: { type: 'string' },
      },
      required: ['taskId', 'status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  complete_task: {
    name: 'complete_task',
    description: 'Mark a personal task as COMPLETED by taskId or matching title.',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: 'Task ID to complete.' },
        title: { type: 'string', description: 'Task title keyword if taskId is not known.' },
      },
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string' },
        status: { type: 'string' },
      },
      required: ['status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  cancel_task: {
    name: 'cancel_task',
    description: 'Cancel an individual personal task by taskId or matching title.',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: 'Task ID to cancel.' },
        title: { type: 'string', description: 'Task title keyword if taskId is not known.' },
      },
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string' },
        status: { type: 'string' },
      },
      required: ['status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  clear_all_reminders: {
    name: 'clear_all_reminders',
    description: 'Bulk delete all locally stored reminders. HIGH risk requiring explicit confirmation and Admin authorization.',
    inputSchema: {
      type: 'object',
      properties: {
        confirm: { type: 'boolean', description: 'Explicit confirmation boolean (must be true).' },
      },
      required: ['confirm'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        clearedCount: { type: 'number' },
        status: { type: 'string' },
      },
      required: ['status'],
    },
    riskLevel: RISK_TIERS.HIGH,
    requiresAdmin: true,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  clear_all_tasks: {
    name: 'clear_all_tasks',
    description: 'Bulk delete all locally stored tasks. HIGH risk requiring explicit confirmation and Admin authorization.',
    inputSchema: {
      type: 'object',
      properties: {
        confirm: { type: 'boolean', description: 'Explicit confirmation boolean (must be true).' },
      },
      required: ['confirm'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        clearedCount: { type: 'number' },
        status: { type: 'string' },
      },
      required: ['status'],
    },
    riskLevel: RISK_TIERS.HIGH,
    requiresAdmin: true,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  delete_task: {
    name: 'delete_task',
    description: 'Delete a single locally stored personal task by taskId or matching title.',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: 'Task ID to delete.' },
        title: { type: 'string', description: 'Task title keyword if taskId is unknown.' },
      },
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: { taskId: { type: 'string' }, deleted: { type: 'boolean' } },
      required: ['deleted'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  reopen_task: {
    name: 'reopen_task',
    description: 'Reopen a completed or cancelled personal task back to PENDING.',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: 'Task ID to reopen.' },
        title: { type: 'string', description: 'Task title keyword if taskId is unknown.' },
      },
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: { taskId: { type: 'string' }, status: { type: 'string' } },
      required: ['status'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  get_today_tasks: {
    name: 'get_today_tasks',
    description: 'Get locally stored personal tasks due today (plus active undated tasks).',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: { count: { type: 'number' }, tasks: { type: 'array' } },
      required: ['count', 'tasks'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  get_upcoming_tasks: {
    name: 'get_upcoming_tasks',
    description: 'Get locally stored active tasks with future due dates.',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: { count: { type: 'number' }, tasks: { type: 'array' } },
      required: ['count', 'tasks'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  get_overdue_tasks: {
    name: 'get_overdue_tasks',
    description: 'Get locally stored active tasks whose due date is in the past.',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: { count: { type: 'number' }, tasks: { type: 'array' } },
      required: ['count', 'tasks'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  search_tasks: {
    name: 'search_tasks',
    description: 'Search locally stored personal tasks by keyword across title, description, and category.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search keyword.' },
      },
      required: ['query'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: { count: { type: 'number' }, tasks: { type: 'array' } },
      required: ['count', 'tasks'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  get_task_summary: {
    name: 'get_task_summary',
    description: 'Compute real local task completion statistics from on-device SQLite.',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        total: { type: 'number' },
        pending: { type: 'number' },
        completed: { type: 'number' },
        overdue: { type: 'number' },
        dueToday: { type: 'number' },
        completionRate: { type: 'number' },
      },
      required: ['total', 'pending', 'completed'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  get_daily_briefing: {
    name: 'get_daily_briefing',
    description: 'Return real local Today Dashboard briefing (pending tasks, overdue tasks, completed today, next reminder).',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        pendingTasks: { type: 'number' },
        completedTasks: { type: 'number' },
        overdueTasks: { type: 'number' },
        activeReminders: { type: 'number' },
      },
      required: ['pendingTasks', 'completedTasks', 'activeReminders'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  update_proactive_preferences: {
    name: 'update_proactive_preferences',
    description: 'Update user-configured proactive assistant preferences locally on-device.',
    inputSchema: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['OFF', 'REMINDERS_ONLY', 'SMART_SUGGESTIONS'] },
        proactiveSpeechEnabled: { type: 'boolean' },
        notificationOnlyMode: { type: 'boolean' },
        cooldownMinutes: { type: 'number' },
        maxDailySuggestions: { type: 'number' },
        quietHoursEnabled: { type: 'boolean' },
        quietHoursStart: { type: 'string' },
        quietHoursEnd: { type: 'string' },
      },
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: { success: { type: 'boolean' } },
      required: ['success'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    timeout: 5000,
    enabled: true,
  },

  // ── Phase 15B: Cloud-safe vault launcher (NO private data ever sent to cloud) ──
  open_personal_memory: {
    name: 'open_personal_memory',
    description: 'Open the protected on-device Personal Memory Vault screen so the owner can authenticate locally. Never returns or receives private memory values.',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        navigateTo: { type: 'string' },
        privateDataExposed: { type: 'boolean' },
      },
      required: ['navigateTo'],
    },
    riskLevel: RISK_TIERS.LOW,
    requiresAdmin: false,
    requiresDevice2FA: false,
    executionLayer: 'device_native',
    cloudExposed: true,
    timeout: 5000,
    enabled: true,
  },

  // ── Phase 15B: Protected local-only memory tools (EXCLUDED from cloud AI models) ──
  remember_memory: {
    name: 'remember_memory',
    description: 'Protected local-only memory creation executed exclusively inside native Kotlin after owner auth.',
    inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
    outputSchema: { type: 'object', properties: { status: { type: 'string' } }, required: ['status'] },
    riskLevel: RISK_TIERS.HIGH,
    requiresAdmin: true,
    requiresDevice2FA: false,
    executionLayer: 'local_private_vault',
    cloudExposed: false,
    timeout: 10000,
    enabled: true,
  },
  recall_memory: {
    name: 'recall_memory',
    description: 'Protected local-only memory recall executed exclusively inside native Kotlin after owner auth.',
    inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
    outputSchema: { type: 'object', properties: { status: { type: 'string' } }, required: ['status'] },
    riskLevel: RISK_TIERS.HIGH,
    requiresAdmin: true,
    requiresDevice2FA: false,
    executionLayer: 'local_private_vault',
    cloudExposed: false,
    timeout: 10000,
    enabled: true,
  },
  update_memory: {
    name: 'update_memory',
    description: 'Protected local-only memory update executed exclusively inside native Kotlin after owner auth.',
    inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
    outputSchema: { type: 'object', properties: { status: { type: 'string' } }, required: ['status'] },
    riskLevel: RISK_TIERS.HIGH,
    requiresAdmin: true,
    requiresDevice2FA: false,
    executionLayer: 'local_private_vault',
    cloudExposed: false,
    timeout: 10000,
    enabled: true,
  },
  forget_memory: {
    name: 'forget_memory',
    description: 'Protected local-only memory deletion requiring explicit confirmation and fresh device auth.',
    inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
    outputSchema: { type: 'object', properties: { status: { type: 'string' } }, required: ['status'] },
    riskLevel: RISK_TIERS.CRITICAL,
    requiresAdmin: true,
    requiresDevice2FA: true,
    executionLayer: 'local_private_vault',
    cloudExposed: false,
    timeout: 10000,
    enabled: true,
  },
  search_memory: {
    name: 'search_memory',
    description: 'Protected local-only memory search executed exclusively inside native Kotlin after owner auth.',
    inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
    outputSchema: { type: 'object', properties: { status: { type: 'string' } }, required: ['status'] },
    riskLevel: RISK_TIERS.HIGH,
    requiresAdmin: true,
    requiresDevice2FA: false,
    executionLayer: 'local_private_vault',
    cloudExposed: false,
    timeout: 10000,
    enabled: true,
  },
  check_memory: {
    name: 'check_memory',
    description: 'Protected local-only memory existence check executed exclusively inside native Kotlin after owner auth.',
    inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
    outputSchema: { type: 'object', properties: { status: { type: 'string' } }, required: ['status'] },
    riskLevel: RISK_TIERS.HIGH,
    requiresAdmin: true,
    requiresDevice2FA: false,
    executionLayer: 'local_private_vault',
    cloudExposed: false,
    timeout: 10000,
    enabled: true,
  },
};

class ToolRegistryService {
  constructor() {
    this.tools = new Map();
    for (const [name, tool] of Object.entries(TOOLS)) {
      this.tools.set(name, tool);
    }
  }

  /**
   * Get all registered tools.
   * @param {boolean} [onlyEnabled=true]
   * @returns {Array<Object>}
   */
  getTools(onlyEnabled = true) {
    const list = Array.from(this.tools.values());
    return onlyEnabled ? list.filter((t) => t.enabled) : list;
  }

  /**
   * Get a tool by name.
   * @param {string} name
   * @returns {Object|null}
   */
  getTool(name) {
    if (!name || typeof name !== 'string') return null;
    return this.tools.get(name.trim().toLowerCase()) || null;
  }

  /**
   * Resolve an app name or alias against the safe allowlist.
   * @param {string} appNameInput
   * @returns {{ resolved: boolean, canonicalName?: string, candidates?: string[], error?: string }}
   */
  resolveApp(appNameInput) {
    if (!appNameInput || typeof appNameInput !== 'string') {
      return { resolved: false, error: 'App name must be a non-empty string.' };
    }

    const cleaned = appNameInput.trim().toLowerCase();

    // Check if cleaned matches an allowlisted package directly
    if (ALLOWED_PACKAGE_NAMES.has(cleaned)) {
      for (const app of Object.values(APP_ALLOWLIST)) {
        if (app.defaultPackageCandidates.includes(cleaned)) {
          return {
            resolved: true,
            canonicalName: app.canonicalName,
            candidates: [cleaned],
          };
        }
      }
    }

    // Check alias matching
    for (const app of Object.values(APP_ALLOWLIST)) {
      if (app.canonicalName === cleaned || app.aliases.some((alias) => cleaned.includes(alias) || alias.includes(cleaned))) {
        return {
          resolved: true,
          canonicalName: app.canonicalName,
          candidates: app.defaultPackageCandidates,
        };
      }
    }

    return {
      resolved: false,
      error: `App "${appNameInput}" is not in the safe allowlist. Supported apps: ${Object.keys(APP_ALLOWLIST).join(', ')}.`,
    };
  }

  /**
   * Validate a tool call before execution.
   * Checks tool existence, enablement, arguments structure, and argument safety.
   *
   * @param {string} toolName
   * @param {Object} args
   * @returns {{ valid: boolean, tool?: Object, sanitizedArgs?: Object, errorCode?: string, errorMessage?: string }}
   */
  validateToolCall(toolName, args = {}) {
    if (!toolName || typeof toolName !== 'string') {
      return {
        valid: false,
        errorCode: 'INVALID_TOOL_NAME',
        errorMessage: 'Tool name must be a non-empty string.',
      };
    }

    const normalizedName = toolName.trim().toLowerCase();
    const tool = this.getTool(normalizedName);

    if (!tool) {
      logger.warn(`[ToolRegistry] Unknown tool requested: "${toolName}"`);
      return {
        valid: false,
        errorCode: 'UNKNOWN_TOOL',
        errorMessage: `Tool "${toolName}" is not registered.`,
      };
    }

    if (!tool.enabled) {
      logger.warn(`[ToolRegistry] Disabled tool requested: "${toolName}"`);
      return {
        valid: false,
        errorCode: 'TOOL_DISABLED',
        errorMessage: `Tool "${toolName}" is currently disabled.`,
      };
    }

    // Ensure args is an object
    if (typeof args !== 'object' || args === null || Array.isArray(args)) {
      return {
        valid: false,
        errorCode: 'MALFORMED_ARGUMENTS',
        errorMessage: `Arguments for tool "${toolName}" must be a valid JSON object.`,
      };
    }

    const { inputSchema } = tool;
    const sanitizedArgs = {};

    // Check required properties
    for (const reqProp of inputSchema.required || []) {
      if (args[reqProp] === undefined || args[reqProp] === null) {
        return {
          valid: false,
          errorCode: 'MISSING_REQUIRED_ARGUMENT',
          errorMessage: `Missing required argument "${reqProp}" for tool "${toolName}".`,
        };
      }
    }

    // Validate properties and disallow unexpected properties if additionalProperties: false
    for (const [key, value] of Object.entries(args)) {
      const propDef = inputSchema.properties?.[key];
      if (!propDef) {
        if (inputSchema.additionalProperties === false) {
          return {
            valid: false,
            errorCode: 'UNEXPECTED_ARGUMENT',
            errorMessage: `Unexpected argument "${key}" for tool "${toolName}".`,
          };
        }
        continue;
      }

      // Type check
      if (propDef.type === 'string') {
        if (typeof value !== 'string') {
          return {
            valid: false,
            errorCode: 'INVALID_ARGUMENT_TYPE',
            errorMessage: `Argument "${key}" must be a string.`,
          };
        }
        // Check for suspicious injection patterns
        if (/[\x00;`$|&><\n\r]/.test(value)) {
          return {
            valid: false,
            errorCode: 'DANGEROUS_ARGUMENT_CONTENT',
            errorMessage: `Argument "${key}" contains invalid or dangerous control characters.`,
          };
        }
        // Check enum constraints if specified
        if (Array.isArray(propDef.enum) && !propDef.enum.includes(value.trim())) {
          return {
            valid: false,
            errorCode: 'INVALID_ENUM_VALUE',
            errorMessage: `Argument "${key}" must be one of: ${propDef.enum.join(', ')}.`,
          };
        }
        sanitizedArgs[key] = value.trim();
      } else if (propDef.type === 'number' || propDef.type === 'integer') {
        if (typeof value !== 'number' || isNaN(value)) {
          return {
            valid: false,
            errorCode: 'INVALID_ARGUMENT_TYPE',
            errorMessage: `Argument "${key}" must be a number.`,
          };
        }
        if (propDef.type === 'integer' && !Number.isInteger(value)) {
          return {
            valid: false,
            errorCode: 'INVALID_ARGUMENT_TYPE',
            errorMessage: `Argument "${key}" must be an integer.`,
          };
        }
        sanitizedArgs[key] = value;
      } else if (propDef.type === 'boolean') {
        if (typeof value !== 'boolean') {
          return {
            valid: false,
            errorCode: 'INVALID_ARGUMENT_TYPE',
            errorMessage: `Argument "${key}" must be a boolean.`,
          };
        }
        sanitizedArgs[key] = value;
      }
    }

    // Specific validation for open_app
    if (tool.name === 'open_app') {
      const appResolution = this.resolveApp(sanitizedArgs.app);
      if (!appResolution.resolved) {
        return {
          valid: false,
          errorCode: 'APP_NOT_ALLOWLISTED',
          errorMessage: appResolution.error,
        };
      }
      sanitizedArgs.resolvedApp = appResolution.canonicalName;
      sanitizedArgs.packageCandidates = appResolution.candidates;

      if (sanitizedArgs.packageName) {
        if (!ALLOWED_PACKAGE_NAMES.has(sanitizedArgs.packageName)) {
          return {
            valid: false,
            errorCode: 'PACKAGE_NOT_ALLOWLISTED',
            errorMessage: `Package "${sanitizedArgs.packageName}" is not allowlisted for launch.`,
          };
        }
      }
    }

    // Specific validation for set_volume
    if (tool.name === 'set_volume') {
      if (sanitizedArgs.level < 0 || sanitizedArgs.level > 100) {
        return {
          valid: false,
          errorCode: 'INVALID_ARGUMENT_RANGE',
          errorMessage: 'Volume level must be between 0 and 100.',
        };
      }
      if (!sanitizedArgs.stream) {
        sanitizedArgs.stream = 'media';
      }
    }

    // Specific validation for get_volume
    if (tool.name === 'get_volume') {
      if (!sanitizedArgs.stream) {
        sanitizedArgs.stream = 'media';
      }
    }

    // Specific validation for create_alarm
    if (tool.name === 'create_alarm') {
      const { hour, minute } = sanitizedArgs;
      if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
        return {
          valid: false,
          errorCode: 'INVALID_ARGUMENT_RANGE',
          errorMessage: 'Alarm hour must be an integer between 0 and 23.',
        };
      }
      if (!Number.isInteger(minute) || minute < 0 || minute > 59) {
        return {
          valid: false,
          errorCode: 'INVALID_ARGUMENT_RANGE',
          errorMessage: 'Alarm minute must be an integer between 0 and 59.',
        };
      }
      if (sanitizedArgs.label && typeof sanitizedArgs.label === 'string' && sanitizedArgs.label.length > 100) {
        sanitizedArgs.label = sanitizedArgs.label.substring(0, 100);
      }
    }

    // Specific validation for create_timer
    if (tool.name === 'create_timer') {
      const { durationSeconds } = sanitizedArgs;
      if (!Number.isInteger(durationSeconds) || durationSeconds <= 0) {
        return {
          valid: false,
          errorCode: 'INVALID_ARGUMENT_RANGE',
          errorMessage: 'Timer duration must be a positive integer greater than 0.',
        };
      }
      if (sanitizedArgs.label && typeof sanitizedArgs.label === 'string' && sanitizedArgs.label.length > 100) {
        sanitizedArgs.label = sanitizedArgs.label.substring(0, 100);
      }
    }

    // Specific validation for open_system_settings
    if (tool.name === 'open_system_settings') {
      const validTypes = ['wifi', 'bluetooth', 'sound', 'display', 'accessibility', 'app', 'main'];
      if (!validTypes.includes(sanitizedArgs.type)) {
        return {
          valid: false,
          errorCode: 'INVALID_ENUM_VALUE',
          errorMessage: `Settings type must be one of: ${validTypes.join(', ')}.`,
        };
      }
    }

    // Specific validation for open_dialer and start_phone_call
    if (tool.name === 'open_dialer' || tool.name === 'start_phone_call') {
      const rawNumber = sanitizedArgs.phoneNumber;
      if (typeof rawNumber !== 'string') {
        return {
          valid: false,
          errorCode: 'INVALID_PHONE_NUMBER',
          errorMessage: 'Phone number must be a valid string.',
        };
      }

      const trimmed = rawNumber.trim();
      if (trimmed.length < 3 || trimmed.length > 25) {
        return {
          valid: false,
          errorCode: 'INVALID_PHONE_NUMBER',
          errorMessage: 'Phone number must be between 3 and 25 characters.',
        };
      }

      // Check for forbidden control or injection characters
      if (/[\x00;`$|&><\n\r]/.test(trimmed)) {
        return {
          valid: false,
          errorCode: 'DANGEROUS_ARGUMENT_CONTENT',
          errorMessage: 'Phone number contains invalid or dangerous control characters.',
        };
      }

      // Allowed characters: leading +, digits, spaces, hyphens, parentheses, dots
      const validPattern = /^[+]?[0-9\s\-().]{3,25}$/;
      if (!validPattern.test(trimmed)) {
        return {
          valid: false,
          errorCode: 'INVALID_PHONE_NUMBER',
          errorMessage: 'Phone number contains invalid characters. Only digits, +, spaces, hyphens, and parentheses are allowed.',
        };
      }

      const digitsOnly = trimmed.replace(/\D/g, '');
      if (digitsOnly.length < 3) {
        return {
          valid: false,
          errorCode: 'INVALID_PHONE_NUMBER',
          errorMessage: 'Phone number must contain at least 3 digits.',
        };
      }

      // Emergency number protection
      const EMERGENCY_NUMBERS = new Set(['112', '911', '999', '100', '101', '102', '108', '000', '119', '993']);
      const isEmergency =
        EMERGENCY_NUMBERS.has(digitsOnly) ||
        Array.from(EMERGENCY_NUMBERS).some(
          (em) => digitsOnly === em || (digitsOnly.length >= 3 && digitsOnly.startsWith(em) && digitsOnly.length <= 4)
        );

      if (isEmergency) {
        return {
          valid: false,
          errorCode: 'EMERGENCY_NUMBER_BLOCKED',
          errorMessage: 'Emergency numbers cannot be automatically called. Please use your device emergency dialer directly.',
        };
      }

      const normalized = trimmed.startsWith('+') ? '+' + digitsOnly : digitsOnly;
      const masked = digitsOnly.length >= 4 ? '******' + digitsOnly.slice(-4) : '******';
      sanitizedArgs.phoneNumber = normalized;
      sanitizedArgs.maskedNumber = masked;
    }

    // Specific validation for open_sms_composer, draft_sms, and send_sms
    if (tool.name === 'open_sms_composer' || tool.name === 'draft_sms' || tool.name === 'send_sms') {
      const rawNumber = sanitizedArgs.phoneNumber;
      if (typeof rawNumber !== 'string') {
        return {
          valid: false,
          errorCode: 'INVALID_PHONE_NUMBER',
          errorMessage: 'Phone number must be a valid string.',
        };
      }

      const trimmed = rawNumber.trim();
      if (trimmed.length < 3 || trimmed.length > 25) {
        return {
          valid: false,
          errorCode: 'INVALID_PHONE_NUMBER',
          errorMessage: 'Phone number must be between 3 and 25 characters.',
        };
      }

      // Check for forbidden control or injection characters
      if (/[\x00\x1b;`$|&><\n\r]/.test(trimmed)) {
        return {
          valid: false,
          errorCode: 'DANGEROUS_ARGUMENT_CONTENT',
          errorMessage: 'Phone number contains invalid or dangerous control characters.',
        };
      }

      // Allowed characters: leading +, digits, spaces, hyphens, parentheses, dots
      const validPattern = /^[+]?[0-9\s\-().]{3,25}$/;
      if (!validPattern.test(trimmed)) {
        return {
          valid: false,
          errorCode: 'INVALID_PHONE_NUMBER',
          errorMessage: 'Phone number contains invalid characters. Only digits, +, spaces, hyphens, and parentheses are allowed.',
        };
      }

      const digitsOnly = trimmed.replace(/\D/g, '');
      if (digitsOnly.length < 3) {
        return {
          valid: false,
          errorCode: 'INVALID_PHONE_NUMBER',
          errorMessage: 'Phone number must contain at least 3 digits.',
        };
      }

      // Emergency number protection
      const EMERGENCY_NUMBERS = new Set(['112', '911', '999', '100', '101', '102', '108', '000', '119', '993']);
      const isEmergency =
        EMERGENCY_NUMBERS.has(digitsOnly) ||
        Array.from(EMERGENCY_NUMBERS).some(
          (em) => digitsOnly === em || (digitsOnly.length >= 3 && digitsOnly.startsWith(em) && digitsOnly.length <= 4)
        );

      if (isEmergency) {
        return {
          valid: false,
          errorCode: 'EMERGENCY_NUMBER_BLOCKED',
          errorMessage: 'Emergency numbers cannot be messaged via automated SMS. Please use your device emergency dialer directly.',
        };
      }

      // Message validation
      const rawMessage = sanitizedArgs.message;
      if (typeof rawMessage !== 'string') {
        return {
          valid: false,
          errorCode: 'INVALID_MESSAGE',
          errorMessage: 'Message must be a valid string.',
        };
      }

      const trimmedMessage = rawMessage.trim();
      if (trimmedMessage.length === 0) {
        return {
          valid: false,
          errorCode: 'INVALID_MESSAGE',
          errorMessage: 'Message cannot be empty.',
        };
      }

      if (trimmedMessage.length > 1000) {
        return {
          valid: false,
          errorCode: 'INVALID_MESSAGE',
          errorMessage: 'Message length exceeds maximum limit of 1000 characters.',
        };
      }

      // Reject dangerous control bytes (null byte, escape)
      if (/[\x00\x1b]/.test(rawMessage)) {
        return {
          valid: false,
          errorCode: 'DANGEROUS_ARGUMENT_CONTENT',
          errorMessage: 'Message contains dangerous control bytes.',
        };
      }

      const normalized = trimmed.startsWith('+') ? '+' + digitsOnly : digitsOnly;
      const masked = digitsOnly.length >= 4 ? '******' + digitsOnly.slice(-4) : '******';
      sanitizedArgs.phoneNumber = normalized;
      sanitizedArgs.maskedNumber = masked;
      sanitizedArgs.message = trimmedMessage;
      sanitizedArgs.messageLength = trimmedMessage.length;
    }

    // Specific validation for search_contacts
    if (tool.name === 'search_contacts') {
      const rawQuery = sanitizedArgs.query;
      if (typeof rawQuery !== 'string') {
        return {
          valid: false,
          errorCode: 'INVALID_QUERY',
          errorMessage: 'Search query must be a valid string.',
        };
      }
      const trimmedQuery = rawQuery.trim();
      if (trimmedQuery.length === 0) {
        return {
          valid: false,
          errorCode: 'INVALID_QUERY',
          errorMessage: 'Search query cannot be empty.',
        };
      }
      if (trimmedQuery.length > 100) {
        return {
          valid: false,
          errorCode: 'INVALID_QUERY',
          errorMessage: 'Search query exceeds maximum length of 100 characters.',
        };
      }
      if (/[\x00\x1b;`$|&><\n\r]/.test(rawQuery)) {
        return {
          valid: false,
          errorCode: 'DANGEROUS_ARGUMENT_CONTENT',
          errorMessage: 'Search query contains dangerous control or injection characters.',
        };
      }
      sanitizedArgs.query = trimmedQuery;
    }

    // Specific validation for resolve_contact_phone
    if (tool.name === 'resolve_contact_phone') {
      const rawContactId = sanitizedArgs.contactId;
      if (typeof rawContactId !== 'string' || !rawContactId.trim()) {
        return {
          valid: false,
          errorCode: 'INVALID_ARGUMENTS',
          errorMessage: 'contactId must be a non-empty string.',
        };
      }
      if (/[\x00\x1b;`$|&><\n\r]/.test(rawContactId)) {
        return {
          valid: false,
          errorCode: 'DANGEROUS_ARGUMENT_CONTENT',
          errorMessage: 'contactId contains invalid characters.',
        };
      }
      const rawIndex = sanitizedArgs.phoneIndex;
      if (typeof rawIndex !== 'number' || !Number.isInteger(rawIndex) || rawIndex < 0 || rawIndex > 50) {
        return {
          valid: false,
          errorCode: 'INVALID_ARGUMENTS',
          errorMessage: 'phoneIndex must be a non-negative integer <= 50.',
        };
      }
      sanitizedArgs.contactId = rawContactId.trim();
    }

    // Specific validation for Phase 14D Reminder & Task tools
    if (tool.name === 'create_reminder' || tool.name === 'update_reminder') {
      if (sanitizedArgs.title !== undefined) {
        if (!sanitizedArgs.title || sanitizedArgs.title.length > 160) {
          return {
            valid: false,
            errorCode: 'INVALID_REMINDER_TITLE',
            errorMessage: 'Reminder title must be between 1 and 160 characters.',
          };
        }
      }
      if (sanitizedArgs.scheduledAt !== undefined) {
        const parsedTime = Date.parse(sanitizedArgs.scheduledAt);
        if (Number.isNaN(parsedTime)) {
          return {
            valid: false,
            errorCode: 'INVALID_REMINDER_DATE',
            errorMessage: 'scheduledAt must be a valid ISO 8601 date-time string.',
          };
        }
        if (parsedTime <= Date.now() - 5000) {
          return {
            valid: false,
            errorCode: 'PAST_REMINDER_DATE',
            errorMessage: 'Reminder scheduledAt cannot be in the past.',
          };
        }
        sanitizedArgs.scheduledAt = new Date(parsedTime).toISOString();
      }
      if (sanitizedArgs.timezone !== undefined) {
        try {
          Intl.DateTimeFormat(undefined, { timeZone: sanitizedArgs.timezone });
        } catch {
          return {
            valid: false,
            errorCode: 'INVALID_TIMEZONE',
            errorMessage: `Invalid IANA timezone "${sanitizedArgs.timezone}".`,
          };
        }
      }
      if (tool.name === 'create_reminder') {
        if (!sanitizedArgs.recurrence) sanitizedArgs.recurrence = 'NONE';
        if (sanitizedArgs.notificationEnabled === undefined) sanitizedArgs.notificationEnabled = true;
        if (!sanitizedArgs.timezone) {
          sanitizedArgs.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
        }
      }
    }

    if (tool.name === 'snooze_reminder') {
      const mins = sanitizedArgs.snoozeMinutes !== undefined ? sanitizedArgs.snoozeMinutes : 10;
      if (!Number.isInteger(mins) || mins < 1 || mins > 1440) {
        return {
          valid: false,
          errorCode: 'INVALID_ARGUMENT_RANGE',
          errorMessage: 'snoozeMinutes must be an integer between 1 and 1440.',
        };
      }
      sanitizedArgs.snoozeMinutes = mins;
    }

    if (tool.name === 'create_task' || tool.name === 'update_task') {
      if (sanitizedArgs.title !== undefined && (!sanitizedArgs.title || sanitizedArgs.title.length > 160)) {
        return {
          valid: false,
          errorCode: 'INVALID_TASK_TITLE',
          errorMessage: 'Task title must be between 1 and 160 characters.',
        };
      }
      if (sanitizedArgs.dueDate !== undefined) {
        const parsedDue = Date.parse(sanitizedArgs.dueDate);
        if (Number.isNaN(parsedDue)) {
          return {
            valid: false,
            errorCode: 'INVALID_DUE_DATE',
            errorMessage: 'dueDate must be a valid ISO 8601 date-time string.',
          };
        }
        sanitizedArgs.dueDate = new Date(parsedDue).toISOString();
      }
      if (tool.name === 'create_task' && !sanitizedArgs.priority) {
        sanitizedArgs.priority = 'MEDIUM';
      }
      if (tool.name === 'create_task' && !sanitizedArgs.category) {
        sanitizedArgs.category = 'PERSONAL';
      }
      if (tool.name === 'create_task' && !sanitizedArgs.recurrence) {
        sanitizedArgs.recurrence = 'NONE';
      }
    }

    if (tool.name === 'create_reminder' || tool.name === 'update_reminder') {
      if (sanitizedArgs.recurrenceIntervalDays !== undefined) {
        const iv = sanitizedArgs.recurrenceIntervalDays;
        if (!Number.isInteger(iv) || iv < 1 || iv > 365) {
          return {
            valid: false,
            errorCode: 'INVALID_RECURRENCE_INTERVAL',
            errorMessage: 'recurrenceIntervalDays must be an integer between 1 and 365.',
          };
        }
      }
    }

    if (tool.name === 'clear_all_reminders' || tool.name === 'clear_all_tasks') {
      if (sanitizedArgs.confirm !== true) {
        return {
          valid: false,
          errorCode: 'EXPLICIT_CONFIRMATION_REQUIRED',
          errorMessage: 'Bulk deletion requires explicit confirm=true.',
        };
      }
    }

    return {
      valid: true,
      tool,
      sanitizedArgs,
    };
  }

  /**
   * Format registered tools for Gemini functionDeclarations format.
   * Excludes private local-vault tools (`cloudExposed: false`) so cloud AI models
   * can NEVER see or invoke decrypted personal memory tools.
   * @returns {Array<Object>}
   */
  getGeminiFunctionDeclarations() {
    return this.getTools(true)
      .filter((tool) => tool.cloudExposed !== false)
      .map((tool) => ({
      name: tool.name,
      description: tool.description,
      parameters: {
        type: 'OBJECT',
        properties: Object.fromEntries(
          Object.entries(tool.inputSchema.properties || {}).map(([k, v]) => [
            k,
            {
              type: v.type.toUpperCase(),
              description: v.description || '',
            },
          ])
        ),
        required: tool.inputSchema.required || [],
      },
    }));
  }

  /**
   * Format registered tools for Groq / OpenAI compatible tools format.
   * Excludes private local-vault tools (`cloudExposed: false`).
   * @returns {Array<Object>}
   */
  getGroqTools() {
    return this.getTools(true)
      .filter((tool) => tool.cloudExposed !== false)
      .map((tool) => ({
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description,
        parameters: {
          type: 'object',
          properties: tool.inputSchema.properties || {},
          required: tool.inputSchema.required || [],
        },
      },
    }));
  }

  /**
   * Mask a phone number for privacy-preserving logs and serialized diagnostics.
   * Example: "+919876543210" -> "******3210"
   *
   * @param {string} raw - Raw or normalized phone number
   * @returns {string} Masked representation
   */
  maskPhoneNumber(raw) {
    if (!raw || typeof raw !== 'string') return '******';
    const digits = raw.replace(/\D/g, '');
    return digits.length >= 4 ? '******' + digits.slice(-4) : '******';
  }

  /**
   * Generate sanitized, privacy-safe arguments for diagnostics, telemetry, and logging.
   * Ensures raw phone numbers, passwords, and sensitive text never leak into logs.
   *
   * @param {string} toolName - Name of the tool
   * @param {Object} sanitizedArgs - Validated sanitized arguments
   * @returns {Object} Log-safe copy of arguments
   */
  getSanitizedLogArgs(toolName, sanitizedArgs) {
    if (!sanitizedArgs) return {};
    const logArgs = { ...sanitizedArgs };
    if (toolName === 'open_dialer' || toolName === 'start_phone_call' ||
        toolName === 'open_sms_composer' || toolName === 'draft_sms' || toolName === 'send_sms' ||
        toolName === 'resolve_contact_phone') {
      if (sanitizedArgs.phoneNumber) {
        logArgs.phoneNumber = sanitizedArgs.maskedNumber || this.maskPhoneNumber(sanitizedArgs.phoneNumber);
      }
    }
    if (toolName === 'open_sms_composer' || toolName === 'draft_sms' || toolName === 'send_sms') {
      delete logArgs.message;
      logArgs.messageLength = sanitizedArgs.messageLength || (sanitizedArgs.message ? sanitizedArgs.message.length : 0);
    }
    return logArgs;
  }
}

module.exports = {
  ToolRegistryService,
  toolRegistryService: new ToolRegistryService(),
  APP_ALLOWLIST,
  ALLOWED_PACKAGE_NAMES,
  TOOLS,
};
