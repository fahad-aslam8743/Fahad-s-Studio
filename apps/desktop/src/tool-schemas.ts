export const toolInputSchemas = {
  "list_installed_apps": {
    "type": "object",
    "properties": {},
    "required": [],
    "additionalProperties": false
  },
  "open_app": {
    "type": "object",
    "properties": {
      "name": {
        "type": "string"
      },
      "selection": {
        "type": "string"
      },
      "workspace": {
        "type": "string"
      }
    },
    "required": [
      "name"
    ],
    "additionalProperties": false
  },
  "focus_app": {
    "type": "object",
    "properties": {
      "name": {
        "type": "string"
      },
      "pid": {
        "type": "number"
      }
    },
    "required": [],
    "additionalProperties": false
  },
  "open_settings": {
    "type": "object",
    "properties": {
      "page": {
        "type": "string"
      }
    },
    "required": [],
    "additionalProperties": false
  },
  "list_running_apps": {
    "type": "object",
    "properties": {},
    "required": [],
    "additionalProperties": false
  },
  "close_app": {
    "type": "object",
    "properties": {
      "pid": {
        "type": "number"
      },
      "name": {
        "type": "string"
      }
    },
    "required": [],
    "anyOf": [
      {
        "required": [
          "pid"
        ]
      },
      {
        "required": [
          "name"
        ]
      }
    ],
    "additionalProperties": false
  },
  "window_control": {
    "type": "object",
    "properties": {
      "pid": {
        "type": "number"
      },
      "action": {
        "type": "string",
        "enum": [
          "minimize",
          "maximize",
          "restore",
          "close",
          "focus",
          "left",
          "right",
          "monitor_next",
          "move_to_monitor",
          "minimize_all",
          "restore_all",
          "always_on_top"
        ]
      },
      "name": {
        "type": "string"
      },
      "monitorIndex": {
        "type": "number"
      },
      "alwaysOnTop": {
        "type": "boolean"
      }
    },
    "required": [
      "action"
    ],
    "additionalProperties": false
  },
  "open_website": {
    "type": "object",
    "properties": {
      "url": {
        "type": "string"
      }
    },
    "required": [
      "url"
    ],
    "additionalProperties": false
  },
  "browser_open": {
    "type": "object",
    "properties": {
      "url": {
        "type": "string"
      }
    },
    "required": [
      "url"
    ],
    "additionalProperties": false
  },
  "browser_search": {
    "type": "object",
    "properties": {
      "query": {
        "type": "string"
      },
      "engine": {
        "type": "string",
        "enum": ["google", "youtube"]
      }
    },
    "required": [
      "query"
    ],
    "additionalProperties": false
  },
  "youtube_play": {
    "type": "object",
    "properties": {
      "query": {
        "type": "string"
      }
    },
    "required": [
      "query"
    ],
    "additionalProperties": false
  },
  "browser_inspect": {
    "type": "object",
    "properties": {
      "mode": {
        "type": "string",
        "enum": ["summary", "search", "tabs"]
      },
      "query": {
        "type": "string"
      }
    },
    "required": [
      "mode"
    ],
    "additionalProperties": false
  },
  "browser_page_state": {
    "type": "object",
    "properties": {},
    "required": [],
    "additionalProperties": false
  },
  "browser_click": {
    "type": "object",
    "properties": {"target": {"type": "string"}},
    "required": ["target"],
    "additionalProperties": false
  },
  "browser_fill": {
    "type": "object",
    "properties": {"field": {"type": "string"}, "value": {"type": "string"}},
    "required": ["field", "value"],
    "additionalProperties": false
  },
  "browser_press": {
    "type": "object",
    "properties": {"key": {"type": "string"}},
    "required": ["key"],
    "additionalProperties": false
  },
  "browser_scroll": {
    "type": "object",
    "properties": {
      "direction": {"type": "string", "enum": ["up", "down", "left", "right"]},
      "amount": {"type": "number"}
    },
    "required": ["direction"],
    "additionalProperties": false
  },
  "computer_screen": {
    "type": "object",
    "properties": {},
    "required": [],
    "additionalProperties": false
  },
  "computer_mouse": {
    "type": "object",
    "properties": {
      "action": {"type": "string", "enum": ["move", "click", "double_click", "right_click", "scroll"]},
      "x": {"type": "number"},
      "y": {"type": "number"},
      "direction": {"type": "string", "enum": ["up", "down"]},
      "amount": {"type": "number"}
    },
    "required": ["action"],
    "anyOf": [
      {"properties": {"action": {"const": "scroll"}}},
      {"required": ["x", "y"]}
    ],
    "additionalProperties": false
  },
  "computer_keyboard": {
    "type": "object",
    "properties": {
      "action": {"type": "string", "enum": ["press", "hotkey"]},
      "key": {"type": "string"}
    },
    "required": ["action", "key"],
    "additionalProperties": false
  },
  "browser_nav": {
    "type": "object",
    "properties": {
      "action": {
        "type": "string",
        "enum": ["back", "forward", "reload", "new_tab", "close_tab"]
      },
      "url": {
        "type": "string"
      }
    },
    "required": [
      "action"
    ],
    "additionalProperties": false
  },
  "youtube_search": {
    "type": "object",
    "properties": {
      "query": {
        "type": "string"
      },
      "mode": {
        "type": "string",
        "enum": [
          "results",
          "first"
        ]
      }
    },
    "required": [
      "query"
    ],
    "additionalProperties": false
  },
  "system_volume": {
    "type": "object",
    "properties": {
      "action": {
        "type": "string",
        "enum": [
          "up",
          "down",
          "mute"
        ]
      }
    },
    "required": [
      "action"
    ],
    "additionalProperties": false
  },
  "screen_brightness": {
    "type": "object",
    "properties": {
      "percent": {
        "type": "number"
      }
    },
    "required": [
      "percent"
    ],
    "additionalProperties": false
  },
  "system_radio": {
    "type": "object",
    "properties": {
      "device": {
        "type": "string",
        "enum": [
          "wifi",
          "bluetooth",
          "airplane"
        ]
      },
      "enabled": {
        "type": "boolean"
      }
    },
    "required": [
      "device",
      "enabled"
    ],
    "additionalProperties": false
  },
  "dark_mode": {
    "type": "object",
    "properties": {
      "enabled": {
        "type": "boolean"
      }
    },
    "required": [
      "enabled"
    ],
    "additionalProperties": false
  },
  "lock_screen": {
    "type": "object",
    "properties": {},
    "required": [],
    "additionalProperties": false
  },
  "sleep_pc": {
    "type": "object",
    "properties": {},
    "required": [],
    "additionalProperties": false
  },
  "open_folder": {
    "type": "object",
    "properties": {
      "path": {
        "type": "string"
      }
    },
    "required": [
      "path"
    ],
    "additionalProperties": false
  },
  "find_file": {
    "type": "object",
    "properties": {
      "name": {
        "type": "string"
      },
      "root": {
        "type": "string"
      }
    },
    "required": [
      "name"
    ],
    "additionalProperties": false
  },
  "open_file": {
    "type": "object",
    "properties": {
      "path": {
        "type": "string"
      }
    },
    "required": [
      "path"
    ],
    "additionalProperties": false
  },
  "move_file": {
    "type": "object",
    "properties": {
      "source": {
        "type": "string"
      },
      "destination": {
        "type": "string"
      }
    },
    "required": [
      "source",
      "destination"
    ],
    "additionalProperties": false
  },
  "delete_file": {
    "type": "object",
    "properties": {
      "path": {
        "type": "string"
      }
    },
    "required": [
      "path"
    ],
    "additionalProperties": false
  },
  "screenshot": {
    "type": "object",
    "properties": {},
    "required": [],
    "additionalProperties": false
  },
  "clipboard_read": {
    "type": "object",
    "properties": {},
    "required": [],
    "additionalProperties": false
  },
  "clipboard_write": {
    "type": "object",
    "properties": {
      "text": {
        "type": "string"
      }
    },
    "required": [
      "text"
    ],
    "additionalProperties": false
  },
  "ui_automation": {
    "type": "object",
    "properties": {
      "pid": {
        "type": "number"
      },
      "automationId": {
        "type": "string"
      },
      "action": {
        "type": "string",
        "enum": [
          "invoke",
          "set_value",
          "toggle"
        ]
      },
      "value": {
        "type": "string"
      },
      "expectedName": {
        "type": "string"
      }
    },
    "required": [
      "pid",
      "automationId",
      "action"
    ],
    "additionalProperties": false
  },
  "ui_inspect": {
    "type": "object",
    "properties": {
      "pid": {
        "type": "number"
      },
      "limit": {
        "type": "number"
      }
    },
    "required": [
      "pid"
    ],
    "additionalProperties": false
  },
  "media_control": {
    "type": "object",
    "properties": {
      "action": {
        "type": "string",
        "enum": [
          "play_pause",
          "next",
          "previous",
          "stop"
        ]
      }
    },
    "required": [
      "action"
    ],
    "additionalProperties": false
  },
  "mic_mute": {
    "type": "object",
    "properties": {
      "mute": {
        "type": "boolean"
      }
    },
    "required": [],
    "additionalProperties": false
  },
  "shutdown_pc": {
    "type": "object",
    "properties": {
      "countdownSeconds": {
        "type": "number"
      },
      "reason": {
        "type": "string"
      }
    },
    "required": [],
    "additionalProperties": false
  },
  "restart_pc": {
    "type": "object",
    "properties": {
      "countdownSeconds": {
        "type": "number"
      },
      "reason": {
        "type": "string"
      }
    },
    "required": [],
    "additionalProperties": false
  },
  "abort_shutdown": {
    "type": "object",
    "properties": {},
    "required": [],
    "additionalProperties": false
  },
  "ui_click_button": {
    "type": "object",
    "properties": {
      "name": {
        "type": "string"
      },
      "windowTitle": {
        "type": "string"
      },
      "pid": {
        "type": "number"
      }
    },
    "required": [
      "name"
    ],
    "additionalProperties": false
  },
  "ui_type_text": {
    "type": "object",
    "properties": {
      "text": {
        "type": "string"
      },
      "name": {
        "type": "string"
      },
      "pid": {
        "type": "number"
      }
    },
    "required": [
      "text"
    ],
    "additionalProperties": false
  },
  "ui_read_window_text": {
    "type": "object",
    "properties": {
      "name": {
        "type": "string"
      },
      "pid": {
        "type": "number"
      },
      "limit": {
        "type": "number"
      }
    },
    "required": [],
    "additionalProperties": false
  },
  "youtube_music_play": {
    "type": "object",
    "properties": {
      "query": {
        "type": "string"
      }
    },
    "required": [
      "query"
    ],
    "additionalProperties": false
  },
  "whatsapp_open": {
    "type": "object",
    "properties": {},
    "required": [],
    "additionalProperties": false
  },
  "whatsapp_find_chat": {
    "type": "object",
    "properties": {
      "contact": {
        "type": "string"
      }
    },
    "required": [
      "contact"
    ],
    "additionalProperties": false
  },
  "browser_switch_tab": {
    "type": "object",
    "properties": {
      "query": {
        "type": "string"
      }
    },
    "required": [
      "query"
    ],
    "additionalProperties": false
  },
  "gmail_open": {
    "type": "object",
    "properties": {},
    "required": [],
    "additionalProperties": false
  }
} as const;
