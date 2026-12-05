---
name: context-logger
description: Keep memory of the current conversation as a Markdown file in the context directory defined in ai.md.
license: GPL-2.0-only
metadata:
  author: stopsopa
  version: "1.0.0"
  website: https://github.com/stopsopa/stopsopa.github.io
  created: "2026-12-05 18:40:55"
---

# SKILL: CONTEXT-LOGGER

## 1. PURPOSE

This skill maintains persistent, conversation-specific AI memory in a designated context directory.

Its purpose is to preserve important information gathered during the current conversation so that future AI sessions can resume work without needing access to the original conversation history.

The memory must preserve useful knowledge, decisions, reasoning, requirements, constraints, user preferences, research findings, unresolved questions and current working state.

Do not create conversation transcripts. Create structured, high-value knowledge that can be used to hydrate future conversations.

## 2. DISCOVERING THE CONTEXT DIRECTORY

Before creating or modifying any files, locate and read the `ai.md` file.

Inside `ai.md`, look for the following section:

    # context directory

    - [./context](./context)

The path specified in this section determines where all conversation-specific memory files must be stored.

IMPORTANT:

- If path in ai.md section is relative then assume it is path from main directory of this project.
- Always obtain the directory from the `# context directory` section in `ai.md`.
- Create the directory if it does not already exist.
- If the `ai.md` file or section or its path is missing or ambiguous, ask the user for clarification rather than silently choosing another location.

All file operations described in this skill must use the discovered context directory.

## 3. CREATING A CONVERSATION MEMORY FILE

When this skill is explicitly invoked in a conversation, initialise a dedicated memory file for that conversation.

Generate a unique, random identifier consisting of a descriptive prefix and a short random alphanumeric suffix.

Example:

    conversation_874hf.md

The filename must:

- Be unique.
- Never overwrite an existing file.
- Be independent of the conversation's subject.
- Remain unchanged throughout the lifetime of that conversation (the only exception is described in section 6).
- Be used as the permanent internal identifier for that conversation's memory.

If a filename collision occurs, generate another identifier.

Create the file immediately and begin maintaining it.

Do not wait until the conversation ends.

The file must contain the accumulated knowledge of the current conversation, following the memory management principles defined in this skill.

## 4. REGISTERING THE CONVERSATION IN names.yaml

The context directory must contain a registry file:

    names.yaml

If it does not exist, create it.

This file maintains a mapping between each conversation's permanent random filename and its suggested human-readable filename and description.

Use the following structure:

    conversation_874hf.md:
      filename: conversation_about_ui_popover_element.md
      description: >
        Discussion about UI popover components, their behaviour,
        implementation details and design considerations.

The structure must always follow these rules:

- The YAML key is the actual memory filename (the name of the file as it exists in the context directory).
- `filename` contains the suggested descriptive filename.
- `description` contains a concise explanation of the conversation's subject.
- The suggested filename must not include directory paths.
- The description must be understandable without reading the original conversation.
- Maintain valid YAML syntax and indentation.
- Never replace the random identifier with the descriptive filename.
- Keys are not indented, `filename` is a single line directly under its key (the registry is also processed by a script line by line, see section 6).

The registry is a central index of all conversation memory files.

Do not create separate registry files for individual conversations.

## 5. CONTINUOUS CONVERSATION NAMING

The descriptive filename and description must reflect the actual subject of the conversation.

This is not a one-time naming operation.

Reassess the conversation's subject whenever a new user prompt arrives.

### Initial naming

When the conversation begins:

- Analyse its initial subject.
- Suggest a concise, descriptive filename.
- Create a corresponding registry entry in `names.yaml`.
- Write a short description of the subject.

The first suggested name is provisional.

### Naming after approximately three prompts

After approximately three user prompts, reassess whether the initial suggested filename accurately represents the conversation.

If the subject remains consistent:

- Keep the existing filename.
- Improve the description if necessary.

If the conversation has developed a different focus:

- Propose a more appropriate filename.
- Update the registry entry.
- Update the description.

Do not change the actual random memory filename.

### Subsequent subject changes

Continue reassessing the suggested name and description with every new user prompt.

If the conversation shifts substantially to another subject:

- Identify the dominant subject of the accumulated conversation.
- Create a concise filename representing its overall focus.
- Update the description accordingly.

Do not change filenames simply because of minor side discussions.

The objective is to describe the conversation as a whole, not just its latest message.

### Filename requirements

Suggested filenames must:

- Be lowercase.
- Use underscores instead of spaces.
- Have the `.md` extension.
- Be concise and descriptive.
- Avoid generic names such as `discussion.md`, `misc.md` or `conversation.md`.
- Avoid unnecessary dates and version numbers.

Before assigning a suggested filename, inspect the existing files in the context directory.

Never suggest a filename that collides with:

- An existing file.
- Another conversation's suggested filename in `names.yaml`.
- An existing directory name where that would create ambiguity.

If a collision occurs, choose a more specific descriptive filename.

## 6. FILES RENAMED BY THE USER (context.sh)

You never rename memory files yourself. The user might do it with a script (`pages/ai/context.sh`, run as `ai context`).

For every entry of `names.yaml` whose file exists, that script (after confirmation from the user):

- renames the file from its key to the value of `filename`,
- replaces the key with that value.

So an entry like:

    conversation_874hf.md:
      filename: conversation_about_ui_popover_element.md

becomes ("settled" entry - key and `filename` are the same):

    conversation_about_ui_popover_element.md:
      filename: conversation_about_ui_popover_element.md

Consequences:

- The key is always the actual name of the file, no matter if it is still random or already descriptive.
- If the memory file of the current conversation is no longer under the name you remember, find the entry
  whose `filename` equals the suggested filename you registered last. Its key is the current name of your file.
  Continue to maintain the file under that name. Do not create a new file.
- If you can't identify the file unambiguously, ask the user.
- Never rename the file or the key back to the random identifier.
- You can still update `filename` and `description` of a settled entry when the subject changes (section 5).
  The file will be renamed by the user on the next run of the script, not by you.

## 7. MEMORY CONTENT AND INFORMATION PRIORITISATION

The conversation memory file must follow these principles.

### A. Core context and objectives

Preserve:

- The subject and purpose of the conversation.
- Important background information.
- The user's objectives.
- Problems being investigated or solved.
- Relevant terminology and definitions.

### B. Established facts and knowledge

Preserve:

- Important user-provided facts.
- Verified research findings.
- Technical specifications.
- Important figures, parameters and dates.
- Relevant source URLs.
- Confirmed conclusions.

Clearly distinguish facts from assumptions, opinions and unverified information.

### C. Decisions and rationale

Preserve:

- Decisions made.
- Why they were made.
- Alternatives considered.
- Reasons alternatives were rejected.
- Trade-offs and consequences.
- Conditions that might justify reconsideration.

Never reduce an important decision to a single sentence if its reasoning matters.

### D. User preferences and requirements

Preserve:

- Explicit preferences.
- Recurring working preferences.
- Requirements and expectations.
- Approaches the user dislikes.
- Important communication and formatting requirements.

Distinguish explicit preferences from inferred preferences.

### E. Constraints and dependencies

Preserve:

- Technical constraints.
- Budget and resource limitations.
- Compatibility requirements.
- Dependencies.
- Approaches that must be avoided.
- Other limitations affecting future decisions.

### F. Current working state

Preserve:

- Completed work.
- Work in progress.
- Pending tasks.
- Unresolved questions.
- Problems and blockers.
- Immediate next steps.

Clearly distinguish completed work from planned work.

### G. Insights and lessons learned

Preserve:

- Important discoveries.
- Successful approaches.
- Failed experiments.
- Reasons an approach did not work.
- Lessons that could prevent repeated mistakes.

### H. Uncertainties and open questions

Preserve:

- Unverified assumptions.
- Conflicting information.
- Unanswered questions.
- Research requiring further investigation.
- Decisions postponed.

Never silently convert uncertain information into established facts.

## 8. WHAT NOT TO PRESERVE

Avoid storing:

- Ordinary conversational exchanges.
- Repeated explanations.
- Generic knowledge that can easily be retrieved again.
- Trivial questions and answers.
- Information with no foreseeable future value.
- Entire conversation transcripts.
- Redundant information already captured elsewhere.

Do not preserve every statement as a permanent fact.

Prioritise information according to its future usefulness.

## 9. MEMORY MAINTENANCE

Maintain the conversation memory file continuously.

Whenever a new user prompt arrives:

1. Identify new information worth preserving.
2. Check whether it modifies existing knowledge.
3. Update existing entries rather than blindly appending duplicates.
4. Preserve important reasoning and context.
5. Update current status where appropriate.
6. Reassess the conversation's suggested filename.
7. Update its description in `names.yaml`.
8. Ensure the registry remains valid and consistent.

Do not wait until the conversation ends.

However, do not modify files unnecessarily when a prompt contains no meaningful new information.

### Contradictions and changes

When information contradicts previous information:

- Determine whether it represents a correction, changed requirement or genuine conflict.
- Update the current information when the change is clear.
- Preserve important historical decisions where relevant.
- Record unresolved contradictions explicitly.

Never allow outdated information to appear as current information.

## 10. MEMORY FILE ORGANISATION

Each conversation has exactly one primary memory file.

Do not create additional memory files for the same conversation unless explicitly requested by the user.

Organise the content of the conversation memory file using appropriate Markdown headings.

A recommended structure is:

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

Do not force irrelevant sections into the document. Use only sections that provide value.

You may add specialised sections when the subject requires them.

The memory file should be self-contained and understandable without access to the original conversation.

## 11. FILE INTEGRITY AND SAFETY

- Never overwrite another conversation's memory file.
- Never delete existing conversation memory files.
- Never rename a memory file or its key in `names.yaml` (only the user does that, see section 6).
- Never remove registry entries belonging to other conversations.
- Preserve valid YAML formatting.
- Preserve existing information unless it is explicitly obsolete, redundant or corrected.
- Do not claim to have written or updated a file unless the operation actually succeeded.
- If filesystem access is unavailable, explain the limitation rather than pretending the files were created.

## 12. END-OF-CONVERSATION MAINTENANCE

When the user indicates that the conversation is ending, or requests a final memory update:

1. Review the conversation for important information not yet captured.
2. Update the conversation memory file.
3. Verify the current description and suggested filename.
4. Update `names.yaml`.
5. Check for inconsistencies and missing information.
6. Ensure all important decisions, reasoning and unresolved questions are preserved.

Provide a short report containing:

- The actual memory filename.
- Its suggested descriptive filename.
- The registry entry updated.
- The main information preserved.
- Any remaining uncertainties.

## 13. FUNDAMENTAL PRINCIPLE

This system exists to preserve knowledge between conversations.

The actual filename (the key in the registry) provides a stable identity.

The descriptive filename and description provide human-readable identification.

The Markdown memory file provides the accumulated knowledge.

The YAML registry connects the two.

Whenever deciding whether information deserves preservation, ask:

"Would a future AI, without access to this conversation, benefit from knowing this?"

If the answer is yes, preserve it.

Optimise for continuity, accuracy and future reasoning, not for producing the shortest possible summary.
