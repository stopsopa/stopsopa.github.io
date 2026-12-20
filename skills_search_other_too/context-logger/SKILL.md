---
name: context-logger
description: Maintain persistent memory of the current conversation in the context directory (decisions, reasoning, requirements, constraints, open questions, current working state), so a future AI session can resume work without access to the original conversation. Use when asked to log / save / update context, or to fix names of context files.
license: GPL-2.0-only
metadata:
  author: stopsopa
  version: "1.0.0"
  website: https://github.com/stopsopa/stopsopa.github.io
---


<context-logger>

# 1. PURPOSE

Maintain persistent memory of the current conversation in the context directory, so a future AI session can resume
work without access to the original conversation.

Not a transcript: structured, high-value knowledge (decisions, reasoning, requirements, constraints, preferences,
research findings, open questions, current working state).

Test for every piece of information: "Would a future AI, without access to this conversation, benefit from knowing
this?" If yes, preserve it. Optimise for continuity, accuracy and future reasoning, not for the shortest summary.

**Core rule: record only the factual final state of things, never the process of getting there.**

- Write what is true / decided / done now, as plain statements of fact.
- No chronology, no narration ("first we tried X, then the user said Y, then we switched to Z").
- No intermediate states, superseded versions, drafts or abandoned ideas.
- When something changes, rewrite the entry to the new state - don't append the change as history.
- Knowledge gained along the way is kept only as a current fact or rule, e.g. "X doesn't work with Y because Z
  - don't use it", not as a story of the attempt.
- This rule overrides every other section of this skill when they seem to conflict.

Parts of the system:

- memory file (Markdown) - the accumulated knowledge
- actual filename = key in `names.yaml` - stable identity
- `filename` + `description` in `names.yaml` - human-readable identification

## 2. CONTEXT DIRECTORY

All files of this skill live in `./context` (default).

## 3. MEMORY FILE

On the first user prompt create one memory file for the conversation and keep it updated from then on
(don't wait until the conversation ends). One file per conversation, unless the user asks for more.

Name: `conversation_` + short random alphanumeric suffix, e.g. `conversation_874hf.md`. Must not exist yet.
Not based on the subject (that goes to `filename` in `names.yaml`, section 4). You never change it (see section 6).

## 4. REGISTRY: names.yaml

`names.yaml` in the context directory (create if missing) is the single central index of all memory files.
No separate registry files per conversation.

    conversation_874hf.md:
      filename: 2026-12-16_19:45:08_conversation_about_ui_popover_element.md
      description: >
        Discussion about UI popover components, their behaviour,
        implementation details and design considerations.

- Key = actual name of the memory file as it exists in the context directory. Never replace it with the
  descriptive filename.
- `filename` = suggested descriptive filename: date segment + subject (section 5), no directory paths.
- `description` = concise subject of the conversation, understandable without reading the conversation.
- Valid YAML. Keys are not indented, `filename` is a single line directly under its key (the registry is also
  processed by a script line by line, see section 6).

## 5. NAMING (`filename` + `description`)

Naming is continuous, not a one-time operation. It never changes the actual memory filename.

- Start: analyse the initial subject, create the registry entry with a provisional `filename` and short `description`.
- After approximately three user prompts: reassess. Subject consistent - keep `filename`, improve `description`
  if needed. Focus changed - update both.
- Later: reassess with every new user prompt. On a substantial shift name the dominant subject of the whole
  accumulated conversation, not the latest message. Don't rename because of minor side discussions.

Suggested filename = date segment + `_` + subject + `.md`, e.g. `2026-12-16_19:45:08_conversation_about_ui_popover_element.md`.

Date segment:

- is the moment when the memory file was created, so files sort chronologically
- always comes from the output of this command, never guess it: `date "+%Y-%m-%d_%H:%M:%S"`
- is generated once, with the registry entry. When `filename` changes later, replace only the subject and keep the
  date segment as it is
- belongs only to `filename`, not to the random name of the memory file (section 3)
- is not added to existing entries and files without it, the user does that with `ai status`

Subject must:

- be lowercase, underscores instead of spaces, `.md` extension
- be concise and descriptive, not generic (`discussion.md`, `misc.md`, `conversation.md`)
- have no other dates or version numbers
- not collide (inspect the context directory first) with: an existing file, another conversation's `filename` in
  `names.yaml`, an existing directory name where that would be ambiguous. On collision choose a more specific name.
  Compare subjects without date segments: the same subject with another date is a collision too

## 6. FILES RENAMED BY THE USER (context.sh)

You never rename memory files yourself. The user might do it with a script (`pages/ai/context.sh`, run as `ai context`).

For every entry of `names.yaml` whose file exists, that script (after confirmation from the user):

- renames the file from its key to the value of `filename`,
- replaces the key with that value.

So an entry like:

    conversation_874hf.md:
      filename: 2026-12-16_19:45:08_conversation_about_ui_popover_element.md

becomes ("settled" entry - key and `filename` are the same):

    2026-12-16_19:45:08_conversation_about_ui_popover_element.md:
      filename: 2026-12-16_19:45:08_conversation_about_ui_popover_element.md

Consequences:

- The key is always the actual name of the file, no matter if it is still random or already descriptive.
- If the memory file of the current conversation is no longer under the name you remember, find the entry
  whose `filename` equals the suggested filename you registered last. Its key is the current name of your file.
  Continue to maintain the file under that name. Do not create a new file.
- If you can't identify the file unambiguously, ask the user.
- Never rename the file or the key back to the random identifier.
- You can still update `filename` and `description` of a settled entry when the subject changes (section 5).
  The file will be renamed by the user on the next run of the script, not by you.

## 7. WHAT TO PRESERVE

| category                   | preserve                                                                                                                                                          |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. Context and objectives  | subject and purpose, background, user's objectives, problems investigated or solved, terminology and definitions                                                  |
| B. Facts and knowledge     | user-provided facts, verified research findings, technical specifications, figures / parameters / dates, source URLs, confirmed conclusions                       |
| C. Decisions and rationale | current decisions, why they hold, ruled-out options as rules ("don't use X: reason"), trade-offs and consequences, conditions which might justify reconsideration |
| D. Preferences             | explicit and recurring working preferences, requirements and expectations, approaches the user dislikes, communication and formatting requirements                |
| E. Constraints             | technical constraints, budget and resource limits, compatibility requirements, dependencies, approaches that must be avoided, other limitations                   |
| F. Current working state   | completed work, work in progress, pending tasks, unresolved questions, problems and blockers, immediate next steps                                                |
| G. Insights and lessons    | discoveries, working approaches, known non-working approaches stated as facts with the reason, rules preventing repeated mistakes                                 |
| H. Uncertainties           | unverified assumptions, conflicting information, unanswered questions, research needing further investigation, postponed decisions                                |

Distinctions to keep visible:

- facts vs assumptions, opinions and unverified information - never silently turn uncertain information into a fact
- explicit vs inferred preferences
- completed vs planned work
- never reduce an important decision to a single sentence if its reasoning matters

## 8. WHAT NOT TO PRESERVE

- ordinary conversational exchanges, trivial questions and answers
- repeated explanations, information already captured elsewhere
- generic knowledge which can easily be retrieved again
- information with no foreseeable future value
- entire conversation transcripts
- the process: chronology, sequence of attempts, who said what and when, intermediate or superseded states,
  previous versions of decisions (see core rule in section 1)

Not every statement is a permanent fact. Prioritise by future usefulness. Things might change in that case keep only latest design in the log.

## 9. MAINTENANCE

On every new user prompt (skip file modifications when the prompt brings nothing meaningful):

1. Identify new information worth preserving.
2. Check whether it modifies existing knowledge.
3. Update existing entries rather than appending duplicates.
4. Preserve important reasoning and context.
5. Update current status where appropriate.
6. Reassess the suggested filename and update the description in `names.yaml` (section 5).
7. Ensure the registry remains valid and consistent.
8. Very important: You are not obligated for every prompt to create text in log file. Sometimes it is ok to not do notes. Sometimes prompt operates in the scope of already established design and not doing anything worth logging.

Contradictions with previous information:

- Determine whether it is a correction, a changed requirement or a genuine conflict.
- Change is clear: replace the old information with the current one, don't keep the old version as history/log.
- Unresolved: record the contradiction explicitly (as an open question about the current state).
- Never let outdated information appear as current.

## 10. MEMORY FILE ORGANISATION

Self-contained, understandable without the original conversation. Recommended structure:

    # Conversation Context

    ## Overview

    ## Objectives and Background

    ## Established Facts and Knowledge

    ## Important Decisions and Rationale

    ## Requirements and Constraints

    ## User Preferences

    ## Research and Sources

    ## Insights and Lessons Learned

    ## Current State

    ## Open Questions

    ## Next Steps

Use only sections which provide value, add specialised ones when the subject requires them.

## 11. FILE INTEGRITY AND SAFETY

- Never overwrite or delete another conversation's memory file.
- Never rename a memory file or its key in `names.yaml` (only the user does that, see section 6).
- Never remove registry entries belonging to other conversations.
- Preserve existing information unless it is explicitly obsolete, redundant or corrected.
- Do not claim to have written or updated a file unless the operation actually succeeded.
- If filesystem access is unavailable, explain the limitation rather than pretending the files were created.

</context-logger>
