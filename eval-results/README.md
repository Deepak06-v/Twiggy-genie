# Evaluation Results

- `deterministic/`: Fast offline regression evaluations running all 40 official `twiggy_genie_v1` intents through the deterministic MCP planner (`npm run evals:official`).
- `llm-groq/`: **Real Groq LLM** (`openai/gpt-oss-120b`) evaluations running the exact same 40 official intents through the real allowlisted Genie agent and authenticated `/mcp` server (`npm run evals:groq`). Never falls back silently to deterministic mode.
