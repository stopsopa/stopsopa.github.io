
# list skills locally

```
~/Workspace/SPECIAL_web/SPECIAL_web szdz √ npx skills ls --json | jq --arg pwd "$PWD" '[.[] | select(.path | startswith($pwd + "/skills/") | not)]'
Debugger listening on ws://127.0.0.1:59008/f68fde49-c97d-463b-9cef-cf10cfd9399a
For help, see: https://nodejs.org/en/docs/inspector
Debugger attached.
Debugger listening on ws://127.0.0.1:59011/56d848a0-4e81-479a-8c3a-9e478fbeebc3
For help, see: https://nodejs.org/en/docs/inspector
Debugger attached.
[
  {
    "name": "docker-coding-style",
    "path": "/Users/szdz/Workspace/SPECIAL_web/SPECIAL_web/.agents/skills/docker-coding-style",
    "scope": "project",
    "agents": [
      "Antigravity",
      "Antigravity CLI",
      "Claude Code",
      "Cline",
      "Cursor",
      "Gemini CLI",
      "GitHub Copilot",
      "OpenClaw"
    ]
  },
  {
    "name": "page",
    "path": "/Users/szdz/Workspace/SPECIAL_web/SPECIAL_web/.agents/skills/page",
    "scope": "project",
Waiting for the debugger to di    "agents": [
      "Antigravity",
sconnect...
      "Antigravity CLI",
      "Claude Code",
      "Cline",
      "Cursor",
      "Gemini CLI",
      "GitHub Copilot"
    ]
  }
]
Waiting for the debugger to disconnect...
~/Workspace/SPECIAL_web/SPECIAL_web szdz √ 

```

# list skills globally

```

~/Workspace/SPECIAL_web/SPECIAL_web szdz √ NODE_OPTIONS= npx skills ls -g --json
[
  {
    "name": "ace-editor-web-component",
    "path": "/Users/szdz/.agents/skills/ace-editor-web-component",
    "scope": "global",
    "agents": [
      "Antigravity",
      "Antigravity CLI",
      "Claude Code",
      "Cline",
      "Continue",
      "Cursor",
      "Devin for Terminal",
      "Gemini CLI",
      "GitHub Copilot",
      "Windsurf"
    ]
  },
  {
    "name": "alert-webcomponent",
    "path": "/Users/szdz/.agents/skills/alert-webcomponent",
    "scope": "global",
    "agents": [
      "Antigravity",
      "Antigravity CLI",
      "Claude Code",
      "Cline",
      "Cursor",
      "Gemini CLI",
      "GitHub Copilot"
    ]
  },
  {
    "name": "bash-scripting",
    "path": "/Users/szdz/.agents/skills/bash-scripting",
    "scope": "global",
    "agents": [
      "Antigravity",
      "Antigravity CLI",
      "Claude Code",
      "Cline",
      "Continue",
      "Cursor",
      "Devin for Terminal",
      "Gemini CLI",
      "GitHub Copilot",
      "Windsurf"
    ]
  },
  {
    "name": "bash-tests",
    "path": "/Users/szdz/.agents/skills/bash-tests",
    "scope": "global",
    "agents": [
      "Antigravity",
      "Antigravity CLI",
      "Claude Code",
      "Cline",
      "Cursor",
      "Gemini CLI",
      "GitHub Copilot"
    ]
  },
  {
    "name": "coding-style",
    "path": "/Users/szdz/.agents/skills/coding-style",
    "scope": "global",
    "agents": [
      "Antigravity",
      "Antigravity CLI",
      "Claude Code",
      "Cline",
      "Continue",
      "Cursor",
      "Devin for Terminal",
      "Gemini CLI",
      "GitHub Copilot",
      "Windsurf"
    ]
  },
  {
    "name": "docker-coding-style",
    "path": "/Users/szdz/.agents/skills/docker-coding-style",
    "scope": "global",
    "agents": [
      "Antigravity",
      "Antigravity CLI",
      "Claude Code",
      "Cline",
      "Continue",
      "Cursor",
      "Devin for Terminal",
      "Gemini CLI",
      "GitHub Copilot",
      "Windsurf"
    ]
  },
  {
    "name": "envprocessor",
    "path": "/Users/szdz/.agents/skills/envprocessor",
    "scope": "global",
    "agents": [
      "Antigravity",
      "Antigravity CLI",
      "Claude Code",
      "Cline",
      "Continue",
      "Cursor",
      "Devin for Terminal",
      "Gemini CLI",
      "GitHub Copilot",
      "Windsurf"
    ]
  },
  {
    "name": "gcp-css",
    "path": "/Users/szdz/.agents/skills/gcp-css",
    "scope": "global",
    "agents": [
      "Antigravity",
      "Antigravity CLI",
      "Claude Code",
      "Cline",
      "Cursor",
      "Gemini CLI",
      "GitHub Copilot"
    ]
  },
  {
    "name": "grug",
    "path": "/Users/szdz/.agents/skills/grug",
    "scope": "global",
    "agents": [
      "Antigravity",
      "Antigravity CLI",
      "Claude Code",
      "Cline",
      "Continue",
      "Cursor",
      "Devin for Terminal",
      "Gemini CLI",
      "GitHub Copilot",
      "Windsurf"
    ]
  },
  {
    "name": "hardlink",
    "path": "/Users/szdz/.agents/skills/hardlink",
    "scope": "global",
    "agents": [
      "Antigravity",
      "Antigravity CLI",
      "Claude Code",
      "Cline",
      "Continue",
      "Cursor",
      "Devin for Terminal",
      "Gemini CLI",
      "GitHub Copilot",
      "Windsurf"
    ]
  },
  {
    "name": "modal",
    "path": "/Users/szdz/.agents/skills/modal",
    "scope": "global",
    "agents": [
      "Antigravity",
      "Antigravity CLI",
      "Claude Code",
      "Cline",
      "Cursor",
      "Gemini CLI",
      "GitHub Copilot"
    ]
  },
  {
    "name": "popover-api",
    "path": "/Users/szdz/.agents/skills/popover-api",
    "scope": "global",
    "agents": [
      "Antigravity",
      "Antigravity CLI",
      "Claude Code",
      "Cline",
      "Cursor",
      "Gemini CLI",
      "GitHub Copilot"
    ]
  },
  {
    "name": "preprocessor",
    "path": "/Users/szdz/.agents/skills/preprocessor",
    "scope": "global",
    "agents": [
      "Antigravity",
      "Antigravity CLI",
      "Claude Code",
      "Cline",
      "Cursor",
      "Gemini CLI",
      "GitHub Copilot"
    ]
  },
  {
    "name": "prettier",
    "path": "/Users/szdz/.agents/skills/prettier",
    "scope": "global",
    "agents": [
      "Antigravity",
      "Antigravity CLI",
      "Claude Code",
      "Cline",
      "Cursor",
      "Gemini CLI",
      "GitHub Copilot"
    ]
  },
  {
    "name": "vanilla-tabs",
    "path": "/Users/szdz/.agents/skills/vanilla-tabs",
    "scope": "global",
    "agents": [
      "Antigravity",
      "Antigravity CLI",
      "Claude Code",
      "Cline",
      "Continue",
      "Cursor",
      "Devin for Terminal",
      "Gemini CLI",
      "GitHub Copilot",
      "Windsurf"
    ]
  },
  {
    "name": "xx",
    "path": "/Users/szdz/.agents/skills/xx",
    "scope": "global",
    "agents": [
      "Antigravity",
      "Antigravity CLI",
      "Claude Code",
      "Cline",
      "Continue",
      "Cursor",
      "Devin for Terminal",
      "Gemini CLI",
      "GitHub Copilot",
      "Windsurf"
    ]
  }
]
~/Workspace/SPECIAL_web/SPECIAL_web szdz √ 

```


# delete skill locally or globally 

with -g is globally


```

  npx skills remove PARTICULAR_SKILL -y
  npx skills remove PARTICULAR_SKILL -y -g

```