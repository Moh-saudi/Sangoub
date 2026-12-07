import { supabase } from "../lib/supabase.ts";
import { apiUrl } from "../lib/apiUrl";
import { useState, useRef, useCallback, useEffect } from "react";

export type GeminiTaskMode = "fast" | "general" | "complex";
export type ChatbotRole = "concierge" | "courier_guide" | "nutrition_planner";

export interface ChatTurn {
  id: string;
  role: "user" | "model";
  text: string;
  timestamp: string;
  modelUsed?: string;
  notice?: string;
}

export interface MapsPlaceLink {
  title: string;
  uri: string;
  reviewSnippets: string[];
}

export interface MapsGroundingResult {
  text: string;
  places: MapsPlaceLink[];
  coordinatesUsed: {
    latitude: number;
    longitude: number;
  };
}

async function authorizationHeader() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error("يرجى تسجيل الدخول.");
  return `Bearer ${session.access_token}`;
}

export async function sendGeminiChatMessage(params: {
  message: string;
  history: { role: "user" | "model"; text: string }[];
  taskMode: GeminiTaskMode;
  botRole: ChatbotRole;
  catalogContext?: string;
}): Promise<{ text: string; modelUsed: string; notice?: string }> {
  const response = await fetch(apiUrl("/api/gemini/chat"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: await authorizationHeader(),
    },
    body: JSON.stringify(params),
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || "تعذر الاتصال بالمساعد الذكي.");
  }
  return data;
}

export async function queryGoogleMapsGrounding(params: {
  query: string;
  latitude?: number;
  longitude?: number;
}): Promise<MapsGroundingResult> {
  const response = await fetch(apiUrl("/api/gemini/maps"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: await authorizationHeader(),
    },
    body: JSON.stringify(params),
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || "تعذر جلب بيانات خرائط جوجل.");
  }
  return data;
}

export async function transcribeAudioBlob(blob: Blob, action: 'transcribe' | 'list-voice' = 'transcribe'): Promise<string> {
  const base64Audio = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result as string;
      const base64 = result.includes(",") ? result.split(",")[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error("فشل قراءة الملف الصوتي."));
    reader.readAsDataURL(blob);
  });

  const response = await fetch(apiUrl(`/api/gemini/${action}`), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(action === 'list-voice' ? {} : { Authorization: await authorizationHeader() }),
    },
    body: JSON.stringify({
      audioBase64: base64Audio,
      mimeType: blob.type.split(";")[0] || "audio/webm",
    }),
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || "تعذر تحويل الصوت إلى نص.");
  }
  return data.text || "";
}

export async function readShoppingList(imageBase64: string, signal: AbortSignal): Promise<{ text: string; needsReview: boolean }> {
  const response = await fetch(apiUrl('/api/gemini/read-list'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ imageBase64 }),
    signal,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'تعذرت قراءة القائمة. حاول بصورة أوضح.');
  return { text: data.text || '', needsReview: data.needsReview === true };
}

export function useVoiceRecorder(onTranscribed: (text: string) => void, action: 'transcribe' | 'list-voice' = 'transcribe') {
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mounted = useRef(true);
  const starting = useRef(false);
  const [isStarting, setIsStarting] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const chunksRef = useRef<BlobPart[]>([]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      window.clearTimeout(timer.current);
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        recorder.onstop = null;
        recorder.stop();
      }
      streamRef.current?.getTracks().forEach(track => track.stop());
    };
  }, []);

  const startRecording = useCallback(async () => {
    if (starting.current || mediaRecorderRef.current?.state === 'recording') return;
    starting.current = true;
    setIsStarting(true);
    setVoiceError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) { stream.getTracks().forEach(track => track.stop()); return; }
      streamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/mp4")
          ? "audio/mp4"
          : "";

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          chunksRef.current.push(e.data);
        }
      };

      recorder.onstop = async () => {
        window.clearTimeout(timer.current);
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        if (!mounted.current) return;
        setIsRecording(false);
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });

        if (blob.size < 200) {
          setVoiceError("التسجيل قصير جداً، يرجى التحدث بوضوح.");
          return;
        }

        setIsTranscribing(true);
        try {
          const text = await transcribeAudioBlob(blob, action);
          if (!mounted.current) return;
          if (text.trim()) {
            onTranscribed(text.trim());
          } else {
            setVoiceError("لم يتم التعرف على كلام واضح، حاول مرة أخرى.");
          }
        } catch (err: unknown) {
          if (mounted.current) setVoiceError(
            err instanceof Error
              ? err.message
              : "حدث خطأ أثناء تحويل الصوت لنص.",
          );
        } finally {
          if (mounted.current) setIsTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      if (action === 'list-voice') timer.current = window.setTimeout(() => {
        if (recorder.state === 'recording') recorder.stop();
      }, 30_000);
    } catch {
      streamRef.current?.getTracks().forEach(track => track.stop());
      streamRef.current = null;
      if (mounted.current) setVoiceError(
        "يرجى السماح بصلاحية الميكروفون من المتصفح للتسجيل الصوتي.",
      );
    } finally {
      starting.current = false;
      if (mounted.current) setIsStarting(false);
    }
  }, [action, onTranscribed]);

  const stopRecording = useCallback(() => {
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== "inactive"
    ) {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  }, []);

  const toggleRecording = useCallback(() => {
    if (isRecording) {
      stopRecording();
    } else {
      startRecording();
    }
  }, [isRecording, startRecording, stopRecording]);

  return {
    isStarting,
    isRecording,
    isTranscribing,
    voiceError,
    clearVoiceError: () => setVoiceError(null),
    startRecording,
    stopRecording,
    toggleRecording,
  };
}
