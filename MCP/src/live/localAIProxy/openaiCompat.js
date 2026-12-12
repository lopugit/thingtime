export function normalizeMessages(messages) {
  return messages.map((message) => {
    let content = "";
    if (typeof message.content === "string") {
      content = message.content;
    } else if (Array.isArray(message.content)) {
      content = message.content
        .map((part) => {
          if (typeof part === "string") return part;
          if (part?.type === "text") return part.text || "";
          if (part?.type === "input_text") return part.text || "";
          return "";
        })
        .filter(Boolean)
        .join("\n");
    } else if (message.content != null) {
      content = String(message.content);
    }

    return {
      role: message.role || "user",
      content
    };
  });
}

export function chatCompletionResponse({ model, content, usage }) {
  return {
    id: `chatcmpl-codex-${Date.now().toString(36)}`,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [
      {
        index: 0,
        message: {
          role: "assistant",
          content
        },
        finish_reason: "stop"
      }
    ],
    usage: usage || {
      prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0
    }
  };
}
