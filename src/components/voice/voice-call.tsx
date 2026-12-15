"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AudioLines, Mic, MicOff, Phone, PhoneOff, Volume2 } from "lucide-react";
import { createLocalAudioTrack, Room, RoomEvent, Track, type LocalAudioTrack } from "livekit-client";

import { Button } from "@/components/ui/button";

const messages = {
  idle: "Talk to our receptionist",
  permission: "Allow microphone access",
  connecting: "Connecting…",
  connected: "Waiting for the receptionist…",
  listening: "AI is listening",
  thinking: "AI is thinking",
  speaking: "AI is speaking",
  reconnecting: "Reconnecting…",
  ended: "Call ended",
  silence: "Call ended after a period of silence",
  quota: "Voice limit reached. Please use text chat.",
  busy: "Voice is busy. Please try again shortly.",
  denied: "Allow microphone access in your browser to start a call.",
  error: "Voice is unavailable. Please use text chat.",
};

type Phase = keyof typeof messages;
type Call = {
  room: Room;
  abort: AbortController;
  mic?: LocalAudioTrack;
  timeout?: number;
  timer?: number;
};

function release(call: Call) {
  call.abort.abort();
  clearInterval(call.timer);
  clearTimeout(call.timeout);
  call.room.removeAllListeners();
  call.mic?.stop();
  void call.room.disconnect();
}

function Waveform({ room }: { room: Room }) {
  const bars = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const samples = Array<number>(31).fill(0);
    const timer = window.setInterval(() => {
      const level = Math.max(room.localParticipant.audioLevel,
        ...Array.from(room.remoteParticipants.values(), (p) => p.audioLevel));
      samples.shift();
      samples.push(Math.min(1, Math.sqrt(level) * 1.8));
      samples.forEach((sample, index) => {
        const bar = bars.current?.children[index] as HTMLElement | undefined;
        if (bar) bar.style.height = String(5 + sample * 65) + "px";
      });
    }, 70);
    return () => clearInterval(timer);
  }, [room]);

  return (
    <div ref={bars} className="flex h-20 items-center gap-1 text-primary" aria-hidden="true">
      {Array.from({ length: 31 }, (_, i) => (
        <span key={i} className="h-1 w-1 rounded-full bg-current motion-safe:transition-[height] motion-safe:duration-75" />
      ))}
    </div>
  );
}

export default function VoiceCall({ onChat }: { onChat: () => void }) {
  const current = useRef<Call | null>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const [room, setRoom] = useState<Room | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [elapsed, setElapsed] = useState(0);
  const [muted, setMuted] = useState(false);
  const [needsAudio, setNeedsAudio] = useState(false);

  const finish = useCallback((call: Call, state: Phase) => {
    if (current.current !== call) return;
    current.current = null;
    release(call);
    setRoom(null);
    setPhase(state);
    setNeedsAudio(false);
  }, []);

  useEffect(() => {
    function stop() {
      const call = current.current;
      if (call) finish(call, "ended");
    }
    window.addEventListener("pagehide", stop);
    return () => {
      window.removeEventListener("pagehide", stop);
      const call = current.current;
      current.current = null;
      if (call) release(call);
    };
  }, [finish]);

  async function start() {
    if (current.current) return;
    const room = new Room();
    const call: Call = { room, abort: new AbortController() };
    current.current = call;
    setMuted(false);
    setElapsed(0);
    setPhase("permission");
    setRoom(room);
    try {
      const mic = await createLocalAudioTrack({ echoCancellation: true, noiseSuppression: true });
      if (current.current !== call) {
        mic.stop();
        return;
      }
      call.mic = mic;
      mic.mediaStreamTrack.addEventListener("ended", () => finish(call, "error"), { once: true });
      setPhase("connecting");
      call.timeout = window.setTimeout(() => finish(call, "error"), 30000);
      const response = await fetch("/api/voice/token", { method: "POST", signal: call.abort.signal });
      if (!response.ok) {
        finish(call, response.status === 429 ? "busy" : "error");
        return;
      }
      const { token, url, max_seconds } = await response.json();
      if (current.current !== call) return;
      let ready = false;
      room.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
        if (track.kind !== Track.Kind.Audio || !participant.isAgent || !audio.current) return;
        track.attach(audio.current);
        ready = true;
        clearTimeout(call.timeout);
        setPhase("listening");
      });
      room.on(RoomEvent.ParticipantAttributesChanged, (changed, participant) => {
        const state = changed["lk.agent.state"];
        if (participant.isAgent && ready && (state === "speaking" || state === "listening")) setPhase(state);
      });
      room.on(RoomEvent.DataReceived, (payload, participant, kind, topic) => {
        if (topic !== "dental.state" || !participant?.isAgent) return;
        const state = new TextDecoder().decode(payload);
        if (state === "thinking" || state === "listening") setPhase(state);
        if (state === "ended" || state === "quota" || state === "error" || state === "silence") finish(call, state);
      });
      room.on(RoomEvent.AudioPlaybackStatusChanged, (playing) => setNeedsAudio(!playing));
      room.on(RoomEvent.Reconnecting, () => setPhase("reconnecting"));
      room.on(RoomEvent.Reconnected, () => setPhase(ready ? "listening" : "connected"));
      room.on(RoomEvent.ParticipantDisconnected, (participant) => {
        if (participant.isAgent) finish(call, ready ? "ended" : "error");
      });
      room.on(RoomEvent.Disconnected, () => finish(call, ready ? "ended" : "error"));

      await room.connect(url, token);
      if (current.current !== call) {
        await room.disconnect();
        return;
      }
      if (!ready) setPhase("connected");
      await room.localParticipant.publishTrack(mic, { source: Track.Source.Microphone });
      if (current.current !== call) return;
      const startTime = Date.now();
      call.timer = window.setInterval(() => {
        const seconds = Math.floor((Date.now() - startTime) / 1000);
        if (seconds >= max_seconds) finish(call, "ended");
        else setElapsed(seconds);
      }, 500);
    } catch (error) {
      finish(call, error instanceof Error && error.name === "NotAllowedError" ? "denied" : "error");
    }
  }

  async function toggleMute() {
    const call = current.current;
    if (!call?.mic) return;
    try {
      if (muted) await call.mic.unmute();
      else await call.mic.mute();
      if (current.current === call) setMuted(call.mic.isMuted);
    } catch {
      finish(call, "error");
    }
  }

  const clock = [Math.floor(elapsed / 60), elapsed % 60].map((n) => String(n).padStart(2, "0")).join(":");
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-background/60 px-6 py-5 text-center">
      <audio ref={audio} autoPlay />
      <div className="my-auto flex flex-col items-center gap-5 py-5">
        {room ? (
          <>
            <span className="font-mono text-sm text-muted-foreground tabular-nums">{clock}</span>
            <Waveform room={room} />
          </>
        ) : (
          <span className="rounded-full bg-secondary p-6 text-primary"><AudioLines className="size-10" /></span>
        )}
        <h2 className="text-lg font-semibold" role="status">
          {muted && phase === "listening" ? "Microphone muted" : messages[phase]}
        </h2>
        <p className="max-w-72 text-sm leading-relaxed text-muted-foreground">
          This AI demo answers questions about a fictional clinic. Use made-up details. For appointments, use text chat.
        </p>
        {needsAudio && room && (
          <Button variant="outline" onClick={() => void room.startAudio().catch(() => setNeedsAudio(true))}>
            <Volume2 /> Enable sound
          </Button>
        )}
      </div>
      {room ? (
        <div className="grid grid-cols-2 gap-3">
          <Button size="xl" variant="outline" aria-pressed={muted} disabled={phase === "permission"} onClick={toggleMute}>
            {muted ? <MicOff /> : <Mic />} {muted ? "Unmute" : "Mute"}
          </Button>
          <Button size="xl" variant="destructive" onClick={() => current.current && finish(current.current, "ended")}>
            <PhoneOff /> End call
          </Button>
        </div>
      ) : (
        <Button size="xl" onClick={start}><Phone /> Start a voice call</Button>
      )}
      <Button className="mt-2" variant="ghost" onClick={onChat}>Return to chat</Button>
    </div>
  );
}
