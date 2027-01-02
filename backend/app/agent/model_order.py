"""Which AI writes the answers, and who comes next when it fails. Change the order here.

The first name is asked first. When it is busy or silent, the next one is asked, and so on.
To change the order, move a line. To stop using a model, delete its line. Then deploy the API again.

- "gemini-..." is from Google and needs GEMINI_API_KEY.
- DEEPSEEK is from MegaSeek.dev and needs MEGASEEK_API_KEY.
- "groq:..." is from Groq and needs GROQ_API_KEY.

A model whose key is missing is left out. The privacy page says who gets people's questions, so if
you put DEEPSEEK into CHAT or add a company, change `privacy.leaves` in frontend/messages too.
"""

DEEPSEEK = "deepseek-v4.1-flash"

# Answers in the chat. Someone who chooses DeepSeek there gets it first, and then this list.
CHAT = [
    "gemini-3.8-flash",
    "gemini-3.5-flash-lite",
    "groq:openai/gpt-oss-120b",
]

# Answers for connected apps, which is the tool `ask` of the MCP server.
MCP = [
    "gemini-3.8-flash",
    "gemini-3.5-flash-lite",
    DEEPSEEK,
    "groq:openai/gpt-oss-120b",
]
