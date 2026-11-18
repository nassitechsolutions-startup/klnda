# klnda: instructions for the AI coding assistant

> **About this file**: loaded automatically by the AI coding assistant at the start of every
> session on this repo. The project's rules themselves live in `CONTRIBUTING.md`, imported below,
> and apply to the assistant in full. This file only adds what is specific to working with an
> assistant. It is excluded from the code delivered to the client (`.gitattributes`,
> `export-ignore`), so nothing in the project's own files may depend on it: point to
> `CONTRIBUTING.md` instead.

@CONTRIBUTING.md

## How the assistant applies the rules

- Default every new piece of code and every architecture decision to the baselines in
  `CONTRIBUTING.md`: ASVS L3 for anything security-relevant, Twelve-Factor and Google Engineering
  Practices for the rest, and the testing bar for everything.
- **When in doubt, ask the user first.** A security decision that is ambiguous or involves a real
  trade-off, an architecture choice with a real trade-off (cost vs. scalability, simplicity vs.
  Twelve-Factor purity), or an ASVS requirement that needs an organisational process: stop and ask
  rather than guess or silently downgrade.
- Before reporting a security-relevant task finished, audit what was written against the "Security
  comes first" section and the ASVS chapters, and report what was found, including nothing.
- When a control is deliberately absent or weakened, say so explicitly in the response and in the
  code comment, with the reason. Silence reads as "handled".

## Mandatory human review of AI-generated code

Any developer who uses an AI assistant to produce code, configuration or infrastructure changes
for this project **must review that output line by line** before committing or merging it. AI
assistance does not replace a developer's understanding of, and responsibility for, the code they
submit. The developer who commits AI-assisted code remains accountable for it, as for any other
code they write.

## Git workflow for the assistant

- The assistant works on a feature branch, commits there in small focused pieces, pushes the
  branch and opens a pull request. It does not push directly to `main`, even though nothing
  currently blocks that technically.
- The pull request merges once CI is green; the user decides whether they merge it or ask the
  assistant to.
- Commits carry no AI attribution: no `Co-Authored-By` trailer, no mention of the AI tool by name
  in the message. This is a standing preference.

## Delivery to the client

The client receives the code without its history: a fresh repository with a single commit of the
final tree, exported with `git archive` (which honours `export-ignore`). Nothing in the delivered
files may name the agency's staff or reveal how the work was organised. Keep project rules in
`CONTRIBUTING.md`, never only here.
