# Changelog

## 0.1.70 - 23 December 2026

- Mark a chat done from the sidebar: point at a chat and select the circle beside its age. Sidebar search still finds done chats, with a check mark; select it to reopen one.
- In a VS Code window without an open folder, Claude chats that ran in your home folder open in the Claude sidebar instead of a separate tab.

## 0.1.69 - 22 December 2026

- Older Codex chats are back on the board, in the sidebar and in search. Codex now compresses chats it has not used for a while, and Chat Atlas skipped the compressed files, so whole projects could look empty. Their status, notes and project are unchanged. Reading them needs a recent VS Code version.

## 0.1.68 - 21 December 2026

- Cards always show the last message of the chat. It now updates within seconds while the chat is working, stays visible below a search match or a next step, and is found even when a long stretch of tool output follows it.

## 0.1.67 - 21 December 2026

- Open Claude chats from other projects with the latest Claude Code extension again. Versions after 2.1.334 were refused with "need a compatibility update". Chat Atlas now accepts a newer Windows version when the part of Claude it relies on is unchanged, and still refuses it before opening anything when that part changed.

## 0.1.66 - 13 December 2026

- Start a chat from the sidebar: **New chat** is now the prominent button at the top, with a chat bubble around the plus. It opens a chat in the selected project. The same icon appears when you point at any project. **Create project** moved beside the sort control.
- Hide the conversation list and the sidebar becomes the whole board: the Conversations, Git, Engineering, Usage, Features, feedback and refresh controls move into it and the empty middle section goes away. A Git panel docked at the bottom takes the space beside the sidebar instead.
- Every project lists its four latest chats. The arrow below them shows ten more at a time, and **Show fewer** folds them back. Chats marked **Done** leave this list; sidebar search still finds them.
- Search takes you to the words: cards and sidebar chats show the line where the search matched, with the words highlighted. Select it to list every matching message at the top of Details. For a Claude chat, **Find in Claude chat** copies the words and opens the find box in its tab.
- Search finds messages you sent while Claude was still working, which it missed before, and no longer matches skill instructions that Claude loaded into a chat.
- Select a chat in the sidebar and the board turns to its project.
- Connecting your agents is now hard to miss: while Claude Code or Codex is installed but cannot use the Chat Atlas tools, the sidebar says so and offers **Connect**. **Features** shows each agent with its own switch; before, one connected agent made both look connected. This replaces **Connect agents** in Engineering.
- Marking a chat **Done** closes it and frees its memory: its tab, its Chat Atlas terminal and its Claude Code process. A chat that is still working finishes its turn first. Codex runs all chats in one shared process, so only the tab and terminal close there.
- Unpin a chat with the **×** on its shortcut above the board.
- Drag the sidebar wider in a small window: it can now take all but 320 px of the board, up to 520 px.

## 0.1.65 - 13 December 2026

- Mark a chat done from a script, hook or your own `/done` command: create a file named after the session ID in `~/.claude/chat-atlas/done` or `~/.codex/chat-atlas/done`, and the board ticks that chat as **Done**. A chat you reopen on the board stays open until a newer mark.
- The agent tools `file_impact`, `architecture` and `outline` accept full paths that go through a symlink or junction. Before, they answered that the file was not indexed or not readable.

## 0.1.64 - 12 December 2026

- Mark a chat done from its own tab: the check button in the editor title bar of a Claude Code or Codex chat tab ticks that chat as **Done** on the board without opening it. If Chat Atlas cannot tell which chat a tab holds, you choose it from a list.
- Find a project or chat from the sidebar: the search box above the projects filters by project name and chat content, and highlights the matching words.
- Browse from the sidebar alone: the new button beside the sidebar toggle hides the conversation list, gives the sidebar the space and lists every chat of the open project. Press it again to bring the list back.
- Right-click a project, in the sidebar or on its folder path above the board, for **Open in Explorer**, **Open in Terminal**, **Project Pickup**, **Rename Project…** and **Reconnect Folder…** (or **Link Folder…**). These replace the buttons beside the folder path.
- Select **ready to review** above the board to open the latest finished chat you have not seen yet.
- The selected chat has a clear frame around it on the board and in the sidebar.

## 0.1.63 - 3 December 2026

- Switch agent skills on and off: **Features** has a new **Agent skills** tab with 48 skills for Claude Code and Codex, grouped into Coding, Architecture, Token saving, Agent engineering, UI design, Websites and Content. Each has a switch and a question mark that explains what it changes, what it costs and whose public work the ideas come from. Switching one on writes its skill file where each agent loads skills (`~/.claude/skills` and `~/.agents/skills`); the four habits meant for every task (smallest change, verify before done, concise replies, read and search with discipline) also add one line each to a marked block in `CLAUDE.md` and `AGENTS.md`. Switching off removes only files and lines Chat Atlas wrote. Every skill was written for Chat Atlas from public sources and tested: with the skill, an agent showed more of the intended behaviours than without it in 47 of 48 tests, and 138 of 144 realistic requests picked the right skill with no false matches.
- Drag every separator in the Git view: a grip between **History** and **Local changes** resizes the history, with the diff taking the rest. With **Fit window** off, a second grip under the diff sets its height. In **Keep at bottom**, the line between history and changes drags sideways. Arrow keys adjust a focused separator and a double-click returns it to its default size.
- Sidebar chats open directly and show a spinner while running.
- Keep Git beside the conversations: **Keep at side** docks the Git panel as a full-height column on the right (**Keep at bottom** still docks it below). Drag its left edge to resize it, use the arrow keys on the grip, or double-click to reset; history and changes stack inside it, and the history drops its author and date columns when the panel is narrow. In a window under 1100 px wide it sits at the bottom until the window grows.
- Sort projects by latest activity: the sidebar sort control has a new **Latest** option that puts the project with the most recently updated chat on top. **A–Z** and **Manual** work as before.
- Switch to Git with **Ctrl+G** and back again with the same key, while a project is selected.
- Open Git much faster: a repository you have already viewed appears immediately and refreshes behind it, and the first read no longer runs the commit history in a second round or fetches a text graph that was never shown. Measured on three real projects, the repository read dropped from 3 to 8 seconds to about 1 to 3 seconds.

## 0.1.62 - 3 December 2026

- Pull works in more situations: local changes no longer block it (Git still refuses, before changing anything, when an incoming commit touches a file you edited), a commit made since the last refresh no longer causes "HEAD changed", and a Pull or Push started during the background behind-main fetch now waits for it instead of being refused.
- Pull diverged branches: when both sides have new commits, Pull merges them, or rebases when your `pull.rebase` setting says so. If they conflict, the pull pauses so you can resolve the files here.
- Sign in when needed: Fetch, Pull and Push that you start may open your Git credential manager's sign-in window instead of failing when a token has expired. Background checks still never prompt.
- See what is pending: **Pull** and **Push** show their commit counts, the next useful step is highlighted, an unpublished branch shows **Publish**, and opening the Git view refreshes the remote counts. Fetch also prunes remote branches that were deleted.
- Commit faster: with nothing staged the button becomes **Commit all**, **Commit & push** does both in one step, Ctrl+Enter commits from the message box, and double-clicking a changed file stages or unstages it. The selected file and the file list stay in place while Git works.
- Open HTML and Markdown rendered: `.html` and `.md` files now open as the finished page in a normal editor tab that refreshes when the file changes, including files that a chat, a link or search results open as text. This is on by default and sets VS Code editor associations for these file types once; turn it off with **Open HTML and Markdown rendered** in **Features**. **Chat Atlas: Open Rendered** does the same for one file from the Explorer menu or the editor title bar.
- Resolve conflicts in the Git view: a pull that hits conflicts now pauses instead of undoing itself. The status strip shows **Merge in progress** or **Rebase in progress** with **Continue** and **Abort**; each conflicted file offers **Keep mine**, **Take incoming**, **Open file** and **Mark resolved**.
- Stash and pull: when incoming commits change a file you edited, the message offers **Stash and pull**, which sets your changes aside, pulls, and puts them back. If the pull cannot finish, your changes are put back first.
- Stage with checkboxes: every changed file has a box showing whether it is staged; a dash means only part of it is. **Open file** opens the selected changed file in the editor.
- See recent chats in the sidebar: each project lists its four most recently active chats. Selecting one opens the chat itself, and running chats show a spinner. The **Subfolders** sidebar view, its Features switch and the per-chat subfolder choice are removed.
- Follow links in rendered HTML: links to other local pages load in the same tab, and web links open in your browser.
- Open cross-project Claude tabs with Claude Code 2.1.334.
- **What’s new** at the bottom of the project sidebar opens the changes from the last five versions.

## 0.1.61 - 30 November 2026

- Understand a file, not only its dependencies: selecting a file in **Architecture** shows the comment at its top, its role, which files and folders use it, its tests, its last three commits and its most complex functions. Each dependency link names the functions it imports, or "whole module". **What this file offers to others** lists each export with the files that use it, and **Where to start reading** walks through the file's main functions and then the helpers each one uses, with a link to each line. Choose **Refresh analysis** once so existing snapshots record import names.
- Ask an agent to explain a file: **Copy explain prompt** copies a prompt with this evidence, ready to paste into a Claude Code or Codex chat.
- Turn features on and off in one place: the settings button now opens **Features**, with switches for agent tools (MCP), highlighting active files, behind-main alerts, chat notifications, opening Claude in a terminal and sidebar subfolders, each with a short explanation. **All settings…** still opens VS Code Settings. Switching agent tools off removes the Chat Atlas MCP server from Claude Code and Codex.
- Watch the last 12 hours of usage: **Usage** opens with tokens and estimated cost per 15 minutes, with cached input shown apart from fresh input and output. The chart updates every minute while Usage is open.
- Let agents find code with fewer tokens: the MCP server adds `locate` (text search grouped by the enclosing function, with its line range), `find_symbol` (where a function, component, type or constant is defined) and `outline` (a file's functions, types and handlers with line ranges). They read the files currently on disk, so results stay right after an agent edits code. **Connect agents** also appends a short navigation section to your global `CLAUDE.md` and `AGENTS.md`, between `chat-atlas` markers, only once and without changing existing text; delete the block to remove it.
- Start VS Code faster: Engineering snapshots are now stored in a file in Chat Atlas's storage folder instead of the extension state VS Code loads at every start. Existing snapshots move there on the next save.
- Pull and push safely while the behind-main check runs: the background fetch now holds the repository, so a Pull or Push started at the same moment is refused with a message instead of racing it.
- Keep later board changes saved after a storage error: one failed save no longer stops the saves that follow.
- Open a chat without making it look active: a card's last activity, its **Active** time, the blue recent tint, **Updated** and the **Last updated** sort now come from the chat's newest message or agent step. Before, opening, resuming or renaming a chat rewrote the transcript or Codex's title index and reset them, as happened for most recently opened Claude chats.

## 0.1.60 - 28 November 2026

- Keep your computer responsive: when a Git check times out or is canceled, Chat Atlas now ends the real `git.exe` on Windows, not only its launcher, so slow repositories no longer pile up background Git processes. A project inside a very large repository, such as one accidentally created in your home folder, is skipped by the sidebar Git check for 30 minutes after a timeout, and the Git view no longer watches a repository at your home folder or a drive root.
- Use less CPU while agents work: a growing chat is read only from where Chat Atlas last stopped, so a busy 77 MB transcript costs about 35 ms per update instead of about 2 seconds.
- Open the board faster: after VS Code starts, chats appear in about a second while large transcripts finish loading in the background for search, file evidence and usage.
- Switch chats faster: board updates resend a chat's search text only when it changed, and Details opens before your changes are saved.
- Spot recent work: chats active in the last two hours have a light blue background.

## 0.1.59 - 28 November 2026

- Use less CPU while agents work: changes to subagent transcripts no longer trigger a full board rescan and a Git status round for every linked project. Chat Atlas now checks a transcript once, and skips it from then on if it isn't a chat.
- Run Git only for a visible board: the sidebar change counts and the behind-main check pause while the board is hidden and refresh as soon as you show it again.
- See the checked-out branch under each project in the sidebar, or `detached` with the short commit hash.
- Open cross-project Claude tabs with Claude Code 2.1.332.

## 0.1.58 - 28 November 2026

- Count uncommitted work at a glance: the project sidebar shows how many files are new, modified and deleted next to each colored dot, matching the Git view.
- Know when to pull: a down arrow in the sidebar counts commits on the remote main branch that your current branch lacks, on main or a feature branch, and a notification with **Open Git** appears when a project falls behind. Chat Atlas fetches the remote at most every 10 minutes while the board refreshes; **Settings → Chat Atlas → Check Behind Main** turns this off.
- Map and measure large source files: the engineering analyzer now reads files up to 4 MB, up from 512 KB, so generated or bundled components such as a 2 MB dashboard appear in the graph and Quality view. The 24 MB total input cap is unchanged.

## 0.1.57 - 28 November 2026

- Know when an agent needs you without opening every chat: cards show **Asks you** when Codex or Claude Code asked a question and is waiting for your answer, and **Finished** when a task completed since you last opened the chat. The heading counts them, and **Project pickup** lists them first. Permission prompts are not written to transcripts and are not detected.
- Get a VS Code notification with **Open chat** when a chat asks you a question. **Settings → Chat Atlas → Notifications** switches it off or extends it to finished tasks.
- See Claude Code's own session titles on cards when no custom title is set, and in Details the lines added and removed and the cost Claude Code recorded for the session.
- Search finds only chats that contain the words you type, at the start of words in their messages, title or note, so `test` still finds "tests": `3D` no longer matches commit hashes or colours such as `3dd2f`, nor every chat in a project or topic whose name matches. **Last match** on a result opens the last message containing the words, highlighted, with the exchange around it; **Find passage…** lists matches newest first.

## 0.1.56 - 27 November 2026

- See token usage and estimated cost in the new **Usage** view: tokens by day, model, project and conversation, read from the Codex and Claude Code transcripts you already have. Choose 7 days, 30 days or all time, and narrow to a project. **Codex plan** shows the 5-hour and weekly limits, reset times and credits that Codex reports. Conversation details show tokens, cache share, model and cost; the status bar shows today's total.
- Set per-model prices in **Settings → Chat Atlas → Model Pricing**. Claude models are preconfigured; unpriced models show no cost and mark totals with `+`.
- Spot projects with uncommitted work from the sidebar: green, orange and red dots beside a project mean new, modified and deleted files in its repository.

## 0.1.55 - 27 November 2026

- Browse changed files as a folder tree, like Fork: folders come first, single-child folders merge into one row, and collapsed folders stay collapsed. **Tree** switches back to a flat list.
- See whether each changed file is new, modified, deleted or renamed everywhere, including when inspecting a commit: **N**, **M**, **D** and **R** badges now appear for commits, Unstaged, Staged and Untracked, not only in All.
- Resize the Git view: drag the edge of the changed-files pane or the Commit, Author and Date column edges in the history. Arrow keys adjust, double-click resets, and widths are remembered.

## 0.1.54 - 27 November 2026

- Find chats with a running task in **Project pickup**, listed first under **Running**, even when they are not marked In progress or Waiting.

## 0.1.53 - 27 November 2026

- See when each conversation was last active: every card shows **Active 3h ago** (a date after 30 days), next to the created date outside Timeline.
- Sort conversations by **Last updated** or **Newest first** from the new **Sort** menu beside **Show done**. With **Last updated**, Timeline groups chats by the day they were last active. Your choice is remembered.
- Open and refresh the Git view faster: independent Git reads now run together, which matters most on Windows.

## 0.1.52 - 26 November 2026

- Start a new chat in the selected project with **Ctrl+N** (macOS: **Cmd+N**) while the board is focused. Change it with **Chat Atlas: Change New Chat Shortcut** or from the Chat Atlas settings.
- Understand each **Where to start** step in Quality: every recommendation explains why it matters and how to fix it.
- Skip `vendor` folders in Engineering analysis, like `node_modules` and build output.

## 0.1.51 - 25 November 2026

Includes the changes from the 0.1.50 preview package.

- Analyze MATLAB, Java, Kotlin, Scala, C#, Go, Rust, Swift, Dart, PHP, Ruby, Lua, R, Julia, shell and Objective-C projects in Engineering: complexity, complex functions, imports and by-name references (MATLAB path and package functions, same-folder classes), cycles and test reach, including tests matched by name such as FooTest.java or filtTest.m.
- Let Claude Code, Codex and other MCP clients query Engineering evidence through a local, read-only MCP server: quality report, file impact and architecture map. Choose **Connect agents** in Engineering, or run **Chat Atlas: Register MCP Server with Agents**, to register it with the installed agents.
- See each import cycle in Quality as its shortest loop, with the file and line where each file imports the next, and open the first import directly. The quality brief lists the same loop.
- Open Engineering from its own icon button in the board header, beside the Conversations and Git switch.
- Keep Git at the bottom of the board: **Keep at bottom** docks the Git view below your conversations as a compact, resizable pane that updates live as files and branches change. **Expand** returns to the full Git view.

## 0.1.49 - 25 November 2026

- Analyze C, C++, Arduino and Python projects in Engineering: includes and imports, complexity, complex functions, cycles and test reach. Header and implementation pairs appear as one unit on the dependency map.
- List large generated data files (images, fonts, sounds) without reading them, and mark files that are not analyzed with the reason.
- Highlight the selected Engineering view.
- Start new Claude chats and handoffs in the terminal when Claude chats are set to open there.

## 0.1.48 - 25 November 2026

- See Engineering architecture as a layered dependency map: drill into folders, trace a file's imports and importers, and spot cycles and hotspots at a glance.
- Review code quality in the new Quality view: hotspots (complexity × recent commits), complex functions, folder coupling, import cycles, files without importers and source not reached by tests, with a ranked Where to start list and a copyable quality brief for agents.

## 0.1.47 - 23 November 2026

- Open Git Local changes in All, with yellow M badges for modified files and green N badges for new files.

## 0.1.46 - 23 November 2026

- Keep Engineering refresh running through Windows file access-time notifications, temporary Git locks, and Git-ignored output. Real edits still mark the snapshot stale.

## 0.1.45 - 23 November 2026

- Open Engineering from a selected project to capture a local repository snapshot, explore JS/TS imports and review file impact with source evidence.
- Analyze a file from the Git diff inspector and copy a scoped impact brief.

## 0.1.44 - 22 November 2026

- Find chats for a file, review next steps by project, open matching passages with context, and prepare linked handoffs to Codex or Claude Code.

## 0.1.43 - 22 November 2026

- Scan conversations in a date-grouped Timeline list. Workflow and Topics keep their draggable cards.
- Open Projects from narrow windows without changing the desktop sidebar preference.
- Keep keyboard focus and in-progress edits in Details when conversation excerpts arrive.

## 0.1.40 - 22 November 2026

- Start a Claude sidebar draft for another project, append your task, and send it when ready. Atlas uses the folder instruction to file the card and the task for its fallback title. Added Claude 2.1.330 to the verified Windows resume builds.

## 0.1.36 - 21 November 2026

- Choose a focused integrated terminal or native chat window for Claude conversation titles.
- Browse chat files in the current VS Code window, reconnect moved project folders, and create a project from the optional Windows Explorer menu.

## 0.1.34 - 21 November 2026

- Open other projects' Claude chats beside the board and reuse the side editor group. Added compatibility for Windows Claude Code 2.1.326 through 2.1.329.

## 0.1.33 - 15 November 2026

- Add a header bug icon for reporting bugs, requesting features, and viewing existing GitHub issues.
- Open editable report drafts with version details while keeping conversation content private.

## 0.1.32 - 15 November 2026

- Stream large Git diffs into bounded previews, fixing stdout maxBuffer errors in local changes and commit inspection.
- Preserve UTF-8 text, file switching, and Git failure feedback when a preview is truncated.

## 0.1.31 - 15 November 2026

- Stage and unstage individual files or a full comparison without discarding working files.
- Commit staged changes with a multiline message, persistent project drafts, and stale-index validation.
- Publish branches without an upstream and open Azure DevOps PR creation for the pushed source branch.

## 0.1.30 - 15 November 2026

- Ignore Companion Page snapshots when deriving conversation titles, previews, and activity.
- Recover meaningful card titles when the saved Codex title contains full or truncated page metadata.

## 0.1.29 - 15 November 2026

- Mark the checked-out HEAD and distinguish it from the commit being inspected.
- Show upstream ahead/behind counts and compare focused branches with HEAD.
- Add Fetch, fast-forward Pull, and explicit upstream Push with progress, validation, and error feedback.

## 0.1.28 - 15 November 2026

- Fit the Git workspace to the window, giving local changes the remaining height instead of restoring a cramped legacy size.
- Compact history rows and repository controls; hide history for a larger code review area.
- Add saved line wrapping and layout preferences while retaining custom pane heights.

## 0.1.27 - 15 November 2026

- Restore cross-project Claude tabs for Windows Claude 2.1.325, retaining exact bundle compatibility checks.

## 0.1.26 - 15 November 2026

- Add saved Pearl and Dark themes with a VS Code theme option.
- Refine buttons with soft raised and inset surfaces and violet accents for primary actions.
- Improve heading hierarchy, theme contrast, focus states and responsive header controls.

## 0.1.25 - 15 November 2026

- Replace the Git text button with an accessible branch icon.
- Make diffs easier to read with larger text, tighter gutters, and compact patch headers.
- Give the diff more room by default and reduce file-list space on narrow screens.

## 0.1.24 - 15 November 2026

- Focus Git history on local or remote branches from the Tree toolbar or branch labels.
- Remember branch focus per project while preserving the open diff and pane heights.
- Load focused history directly from Git and recover when a saved branch is unavailable.

## 0.1.23 - 15 November 2026

- Improve Git history with coloured branch paths and named branch badges.
- Compact the Git header and remember independent tree and diff heights.
- Clarify file diffs with sticky filenames, change counts, and correct line highlighting.

## 0.1.22 - 14 November 2026

- Create and retrieve cross-project Claude chats in native editor tabs without reloading VS Code or changing workspace roots.
- Keep Claude's own toolbar, permissions, and authentication; reuse open sessions by their original ID.
- Guard the directory bridge against unverified Claude builds (validated on Windows 2.1.323); leave installed Claude files unchanged.

## 0.1.21 - 14 November 2026

- Remove automatic window reloads and workspace reordering for Claude chats.
- Keep native sidebar routing for the first workspace folder and report unsupported cross-project actions without interrupting running chats.

## 0.1.20 - 14 November 2026

- Switch between conversations and a read-only Git dashboard for the selected project.
- Browse graphical commit history, branches, and changed files with highlighted, line-numbered diffs.
- Inspect staged, unstaged, untracked, and committed changes, including first-parent merge comparisons.

- Open Claude conversations in its native sidebar by default.
- Create and resume Claude chats across projects in one VS Code window, retaining workspace folders and restoring the board after a same-window reload.
- Block project switching when indexed chats are running, and validate and expire pending handoffs.

## 0.1.19 - 4 November 2026

- Rename projects on the board while retaining their folders and chat assignments.
- Open new Codex chats without waiting for the background helper to finish shutting down.
- Use conversation text for titles when saved titles are placeholders or skill invocations.

## 0.1.18 - 19 October 2026

- Search user and assistant messages throughout indexed conversations, including the middle of long chats.
- Cache conversation search text and refresh it when transcript files change.

## 0.1.17 - 17 October 2026

- Select all tasks in a section or individual tasks and change their status in one batch. Selection respects the current filters.

## 0.1.16 ? 12 October 2026

- Open the selected project folder or subfolder in Windows Explorer from the folder path.

## 0.1.15 ? 11 October 2026

- Leave new project chats untitled so Codex can generate a title from the conversation.

## 0.1.14 — 10 October 2026

- Remove the project reorder arrows from Manual sorting; retain drag-and-drop and Alt+Up/Down keyboard sorting.
- Keep the current project selected when moving a task, including moves into a new project or moving the last task out.
- Keep the project sidebar visible when task details are open in narrower desktop windows.

## 0.1.13 — 10 October 2026

- Show a spinner beside each sidebar project with running tasks, with its running count on hover.
- Start Codex project chats in the selected working folder in the current window, setting the folder in the background. Claude Code project chats require that folder to be open already.

## 0.1.12 — 10 October 2026

- Start new project chats in the selected project's working folder so their cards join that project. Open a separate project window when another workspace is active.

## 0.1.11 — 10 October 2026

- Keep the page and conversation lists at their current scroll position when selecting chats, opening or closing details, marking chats done, and refreshing the board.

## 0.1.10 — 9 October 2026

- Open the board in Timeline view and show the current version beneath the sidebar title.
- Keep new Codex and Claude Code chats in the current VS Code window, using its current workspace even when another Atlas project is selected.
- Remove the project-window handoff and pending startup chat requests.

## 0.1.9 — 9 October 2026

- Detect running tasks from reasoning, tool activity, completion, and interruption records even when start markers are absent from transcript samples.
- Update the running spinner and frame in place using file notifications and two-second activity checks; retain long-running tasks with a configurable 60-minute inactivity timeout.
- Browse for an existing folder during project creation, or link one later from the project page.
- Show the linked folder beneath the project title and keep conversation assignments and sidebar preferences when linking.
- Open new project chats in the provider's native VS Code UI, with a project-window handoff when another folder is selected.

## 0.1.8 — 9 October 2026

- Keep terminal resume sessions hidden and make CLI resume an explicit action.
- Add optional subfolder filters and editable project placement, with new projects that can link to an existing folder.
- Show a running indicator and frame for recent unfinished turns.
- Start new Codex or Claude Code chats in the provider's native VS Code UI, opening a project window when needed.
- Order the board tabs as Timeline, Workflow, and Topics.

## 0.1.7 — 8 October 2026

- Publish Chat Atlas by LPX as `LPX.lpx-conversation-board` in the VS Code Marketplace.
- Retain the complete conversation board and both provider integrations.
- Use the accepted plain listing and minimal package metadata for future builds.

## 0.1.6 — 8 October 2026

- Give the extension listing the descriptive name Chat Atlas - Local Conversation Board.
- Align the publisher identifier with the publisher dashboard and the license reference with its packaged filename.
- Use descriptive board keywords and a direct, versioned screenshot URL.
- Package only the listed runtime files, documentation, and PNG assets.

## 0.1.5 — 8 October 2026

- Clarify the extension description, publisher attribution, license, category, and support links.
- Keep Marketplace documentation focused on using the board, with development and integration details in the contributor guide.

## 0.1.4 — 7 October 2026

- Prepare Chat Atlas for Marketplace publishing under LPX.

## 0.1.3 — 7 October 2026

- Resize the project sidebar by dragging its right edge or using the arrow keys, and retain its width when reopening the board.
- Double-click the edge or press Enter to restore the default width.
- Keep the conversation board responsive as the sidebar grows or the window narrows.

## 0.1.2 — 7 October 2026

- Remove projects from the sidebar and restore them through Hidden projects.
- Choose alphabetical or manual project sorting. Drag projects or use the up/down controls to reorder them.
- Remember hidden projects and manual order across board reopenings and VS Code restarts.

## 0.1.1 — 7 October 2026

First community release of Chat Atlas.

- Organize local Codex and Claude Code conversations by topic, workflow, or timeline.
- Search and filter conversations, pin important chats, and keep handoff notes.
- Mark conversations Done and reopen them without changing the original chat.
- Focus a single column and hide the project sidebar for more room.
- Preview the latest conversation message while keeping cards in chronological order.
- Add the Chat Atlas icon to the extension, editor tab, and board.
- Combine equivalent Windows path spellings and show paths for separate folders with matching project names.

## 0.1.0 — 6 October 2026

Initial local preview.
