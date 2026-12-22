# Chat Atlas by LPX

Chat Atlas organizes local Codex and Claude Code conversation history in a visual board inside Visual Studio Code. It is an independent community project and is not affiliated with OpenAI or Anthropic.

## Start

Requires Visual Studio Code 1.96 or newer and local history from either supported provider. Run **Chat Atlas: Open Board** from the Command Palette, or press **Ctrl+Alt+A** on Windows and Linux or **Cmd+Alt+A** on macOS. While the board is focused, **Ctrl+N** (macOS: **Cmd+N**) starts a new chat in the selected project; change it with **Chat Atlas: Change New Chat Shortcut**.

## Engineering

Select a local Git project, open **Engineering**, and choose **Refresh analysis**. **Overview** shows the last observed branch, commit and working-tree counts. **Architecture** lists indexed files and resolved imports, with links to source evidence. Select a file to see what it is for, which files use it and for which functions, what it offers to other files, and where to start reading; **Copy explain prompt** asks your coding agent to explain it. **Impact** traces dependents and copies a project-scoped Markdown brief. **Changes** opens the Git inspector, where **Analyze impact** starts from the current diff file.

Analysis uses local Git and the TypeScript compiler shipped with compatible desktop VS Code builds. Snapshots remain on the machine. Each project has **Clear snapshot**. Removed files, runtime relationships and unresolved imports can leave gaps in an impact report.

### Connect agents (MCP)

Claude Code and Codex can query the same evidence through Chat Atlas's MCP server, and use it to find code with fewer tokens than searching and reading whole files. Select **Connect** in the sidebar prompt, which appears while Claude Code or Codex is installed but not connected, or switch an agent on in **Features**. Then start a new chat. Node.js must be on PATH, and only local VS Code windows are supported.

Agents tend to keep using their built-in search unless told otherwise. Connecting therefore also adds a short navigation section to your global agent instructions: `CLAUDE.md` in your Claude folder and `AGENTS.md` in your Codex folder. The section sits between `<!-- chat-atlas:start -->` and `<!-- chat-atlas:end -->` markers. Chat Atlas only appends this section to the end of the file and never rewrites what is already there. If the markers are already present, connecting again leaves the file untouched, so you can edit the section freely. Delete the marked block to remove it.

The server runs on your machine. VS Code itself does not host it. Chat Atlas writes a small launcher file to its VS Code storage folder and registers it with each agent's own command-line tool (`claude mcp add` and `codex mcp add`). From then on, the agent starts the server as a child process at the beginning of each session. They exchange JSON-RPC messages over stdin and stdout. No port is opened and no network request is made.

```
 VS Code ─ Chat Atlas extension
   │ 1. writes launcher      globalStorage/…/mcp-server.js
   │ 2. Connect         ──►  claude mcp add / codex mcp add
   ▼                         (user-scope agent config)
 Claude Code / Codex
   │ 3. new session: spawns  node mcp-server.js
   │◄──── stdin/stdout, JSON-RPC ────►┐
   ▼                                  │
 tools/call                    Chat Atlas MCP server
  • locate, find_symbol,         │ 4. reads local Git + source files
    outline                      │    symbol index, import graph,
  • quality_report, file_impact, │    complexity, hotspots
    architecture                 ▼
                              Your repository, read-only
```

| Tool | Answers |
| --- | --- |
| `locate` | Text search with each hit grouped under its enclosing function, component or handler and that function's line range |
| `find_symbol` | Where a function, component, class, type or constant is defined, with its line range |
| `outline` | A file's functions, components, types and handlers with line ranges, so the agent reads only the part it needs |
| `quality_report` | Hotspots, complex functions, import cycles, folder coupling, orphan files, source not reached from tests |
| `file_impact` | Imports, direct and transitive importers, candidate tests and affected folders for one file |
| `architecture` | Dependency map of a folder's children, with lines, complexity, churn and layers |

All tools are static and read-only. `locate`, `find_symbol` and `outline` read the current files on disk, so their answers stay right after the agent edits code. The symbol index is built inside the MCP server process when an agent session starts, so the board itself does no extra work. Runtime loading such as HTML, config and dynamic imports is not seen, so files the server reports as orphaned or untested may still be in use.

### Agent skills

Open **Features** (the sliders icon in the header) and choose **Agent skills** to switch on any of 48 skills for Claude Code and Codex, grouped into Coding, Architecture, Token saving, Agent engineering, UI design, Websites and Content. The question mark beside each one explains what it changes, what it costs and whose public work the ideas come from. A skill that is on is written to `~/.claude/skills` and `~/.agents/skills`, where the agents load it when a task calls for it. The four habits meant for every task (smallest change, verify before done, concise replies, read and search with discipline) also add one line each to a marked block in `CLAUDE.md` and `AGENTS.md`. Switching a skill off removes only files and lines Chat Atlas wrote; a skill file you edited and unmarked is left alone. Only local VS Code windows are supported.

## Working across folders

- Set **Chat Atlas: Claude Tile Action** to **terminal** to focus an integrated terminal when you select a Claude chat title. Details also lets you explicitly open the chat window or start a hidden terminal.
- Choose **Details > Browse files in VS Code** to inspect a chat's working folder. Workspace folders open in Explorer. External folders appear in **Chat Atlas Files** in the same Explorer sidebar. Use its refresh button after files change.
- After moving or renaming a working folder, right-click the old project and choose **Reconnect Folder…**. Browse to its current location. Atlas keeps card notes and uses the original session ID to resume. Claude's terminal can find that ID across projects. Provider history files stay in place.
- On Windows, run **Chat Atlas: Enable Windows Explorer Project Menu** once. Right-click a folder or its background and choose **Create Chat Atlas project here** (under **Show more options** on Windows 11). Review the name and folder in the board, then create the project. Registration is per Windows user. Run **Chat Atlas: Remove Windows Explorer Project Menu** to uninstall the menu.


## Features

- Group conversations by topic, workflow status, or creation date.
- Search and filter by project or provider. Keep separate folders distinct, including folders with matching project names.
- Hide or restore project entries. Sort projects alphabetically or arrange them manually by dragging or Alt+Up/Down.
- Move tasks between projects while keeping the current project selected and sidebar visibility unchanged.
- Browse Timeline as a date-grouped list, or organize cards in Workflow and Topics. Each card shows when it was last active; choose **Sort → Last updated** to put the most recently active chats first. Resize the project sidebar on desktop; on narrow screens, open Projects from the workspace heading.
- Pin conversations, add notes, and mark tasks Done. Completion can be reversed. The check button in a Claude Code or Codex chat tab marks that chat Done without opening the board.
- Preview the latest message and reopen conversations through an installed provider extension or its command-line tool.
- Browse for an existing project folder during creation or link it later. The project page shows its linked path and retains assigned conversations.
- See a running spinner and frame for unfinished tasks. Activity checks update every two seconds; completion and interruption stop the indicator when detected. The inactivity timeout is configurable.
- Start or resume chats in the current window. New Claude chats open in the sidebar. For another project, append your task below the folder instruction and press Send. Atlas uses the sent instruction to file the card. Existing chats resume by original ID and recorded directory. Its native toolbar and authentication remain in control. Retrieve a closed chat from its Atlas card; new cards appear after the first message.
- See a spinner beside sidebar project names while their chats have running tasks.
- See **Asks you** when an agent is waiting for your answer and **Finished** when a task completed since you last looked, with an optional VS Code notification and Open chat action.
- See uncommitted new, modified and deleted file counts beside each project, and get a notification when your branch is behind the remote main so you know to pull.
- Track token usage and estimated cost in **Usage**: by day, model, project and conversation, read from local Codex and Claude Code transcripts, with Codex plan limits when reported. Prices are configurable per model; nothing is sent anywhere.

## Feedback

Use the **bug icon** beside Refresh to report a bug, request a feature, or view existing reports. The native VS Code picker opens [Chat Atlas Issues](https://github.com/dloppini/chat-atlas/issues) in your browser. New reports start as editable drafts with a `[Bug]` or `[Feature]` title and app, VS Code, and platform versions. GitHub sign-in is required to submit; reports are public. Conversation content, project paths and logs are not attached automatically.

## Git dashboard

Select a project and choose **Git** beside **+ Chat** to browse graphical commit history and branches. **All** shows local changes together. Every changed file, in local changes and in commits, carries a status badge: yellow **M** modified, green **N** new, red **D** deleted, blue **R** renamed or copied, orange **U** unmerged. Changed files open as a folder tree with single-child folders merged into one row; collapse folders or choose **Tree** to switch to a flat list. Drag the edge of the changed-files pane, or the Commit, Author and Date column edges in the history, to resize them (arrow keys adjust, double-click resets); widths are remembered. Select **Unstaged**, **Staged**, or **Untracked** for a narrower comparison. Git must be installed and the project folder must belong to a local repository. The dashboard shows the latest 100 commits, marks the checked-out HEAD, and compares the current branch with its upstream. Fetch updates remote references. Pull fast-forwards a clean working tree, and Push sends the current branch to its configured upstream without forcing. Merge comparisons use the first parent. Text previews are bounded, and binary files are identified without rendering their contents.

Stage or unstage the selected file from its diff toolbar, or use **Stage all / Unstage all** for the current comparison. Enter a **Commit message** (with an optional multiline description) and choose **Commit staged**. Only staged changes are included; drafts survive refresh, project switches and window reloads. Git identity, signing and hooks use your existing configuration.

For Azure DevOps Services repositories, **Create PR** opens the Azure PR creation form with the source branch selected. Push the branch first, then choose the target, title, description and reviewers in your authenticated browser and submit there. Azure HTTPS and SSH remotes are supported; choose the **PR remote** when more than one remote is configured. Self-hosted Azure DevOps Server is not detected.

Cross-project Claude tabs support Windows Claude Code bundles 2.1.323 and 2.1.325 through 2.1.330, 2.1.332 and 2.1.334, and any newer build whose panel directory code is unchanged (checked with 2.1.353 and 2.1.354). Atlas opens these tabs beside the board and reuses the side group. A temporary directory bridge leaves installed Claude files and project settings unchanged. A build that changed that code is rejected before opening. Native tab restoration after a VS Code restart is not covered; retrieve saved chats through Atlas.

## Local data

The extension reads local conversation transcripts and selected repository history and file differences, and saves organization preferences in Visual Studio Code's extension state. It does not change provider transcripts, read provider authentication files, or collect telemetry. Its only network activity is an optional `git fetch` of each linked project's remote, at most every 10 minutes, to report when your branch is behind main; turn off **Chat Atlas: Check Behind Main** to stop it. It requires no API key.

Local history paths are configurable in **Settings > Chat Atlas**. Conversation previews are sampled for display; search indexes user and assistant messages throughout indexed transcripts. Remote hosts, archived sessions, and cloud-only history are not indexed automatically. Reopening a conversation requires an installed and signed-in provider extension or command-line tool; provider routing may change with provider updates. Claude create/resume routing was verified with local native fixture histories; authenticated model turns were not tested.

Organization preferences belong to each extension identity. This candidate uses **lpx.lpx-conversation-board**. Disable earlier Chat Atlas previews when switching to avoid duplicate commands; their organization preferences remain separate.

## Source and support

Source code, full usage documentation, and issue reporting are available in the public repository:

https://github.com/dloppini/chat-atlas

Released under the MIT license included in LICENSE.txt.

### Pick up and hand off work

- Right-click a local file in Explorer and choose **Chat Atlas: Find Chats for This File**. Select a result to resume the chat. Recorded edit and read actions appear before path mentions.
- Right-click a project and choose **Project Pickup** for chats with a running task and those marked In progress or Waiting. Edit the next step in the chat’s handoff note.
- Search matches the start of words in a chat's messages, title and note, so `test` finds "tests" and "testing", while `3D` does not match hashes or colours such as `3dd2f`. Each result shows the words where they were found. Select that line to list every matching message in Details, newest first; for a Claude chat, **Find in Claude chat** copies the words and opens the find box in its tab. The sidebar search works the same way and also finds words inside other words. **Find passage…** in Details opens one match with its surrounding messages in an editor.
- In Details, choose **Hand off…**, select an excerpt or write a decision, choose file paths, and enter the next step. Review the preview, then **Copy and open chat**. Paste into the new provider draft and send. Atlas links the chats in Details when it indexes the opening message with the source line.
