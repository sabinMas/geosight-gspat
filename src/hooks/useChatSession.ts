"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Coordinates } from "@/types";

export type ChatReplyMode = "live" | "fallback";

export interface ChatUiMessage {
  id: string;
  role: "system" | "user" | "assistant";
  content: string;
  mode?: ChatReplyMode;
  provider?: "groq" | "deterministic";
  fallbackReason?: string;
}

const INTRO: ChatUiMessage[] = [
  {
    id: "assistant-intro",
    role: "assistant",
    content:
      "Ask about this spot: terrain, trails, hunting access, today's weather and alerts, or hazards.",
  },
];

/**
 * The computer chat's conversation. It lives in the workspace, not in the chat
 * card, so looking at another tab keeps the question and lets its answer
 * arrive. A new place starts a new conversation.
 */
export function useChatSession(location: Coordinates) {
  const [messages, setMessages] = useState<ChatUiMessage[]>(INTRO);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  // A question asked before the spot's live data has loaded waits for it, so the
  // answer can use the weather alerts and forecast instead of guessing.
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const stop = useCallback(() => {
    requestIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
  }, []);

  useEffect(() => {
    stop();
    setLoading(false);
    setMessages(INTRO);
    setPendingQuestion(null);
  }, [location.lat, location.lng, stop]);

  useEffect(() => stop, [stop]);

  return {
    messages,
    setMessages,
    draft,
    setDraft,
    loading,
    setLoading,
    pendingQuestion,
    setPendingQuestion,
    requestIdRef,
    abortControllerRef,
  };
}

export type ChatSession = ReturnType<typeof useChatSession>;
