import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

const RATE = 24_000;
const toBase64 = (samples: Float32Array, inputRate: number) => {
  const pcm = new Int16Array(Math.round(samples.length * RATE / inputRate));
  const ratio = inputRate / RATE;
  for (let i = 0; i < pcm.length; i += 1) { const start = Math.floor(i * ratio); const end = Math.min(samples.length, Math.floor((i + 1) * ratio)); let total = 0; for (let j = start; j < Math.max(end, start + 1); j += 1) total += samples[j] ?? 0; pcm[i] = Math.max(-1, Math.min(1, total / Math.max(end - start, 1))) * 0x7fff; }
  return btoa(String.fromCharCode(...new Uint8Array(pcm.buffer)));
};
const fromBase64 = (encoded: string) => { const raw = atob(encoded); const bytes = Uint8Array.from(raw, (char) => char.charCodeAt(0)); return Float32Array.from(new Int16Array(bytes.buffer), (sample) => sample / 0x8000); };

function App() {
  const [status, setStatus] = useState("Disconnected");
  const [instructions, setInstructions] = useState("You are a warm, concise conversational voice assistant.");
  const [lines, setLines] = useState<string[]>([]);
  const ws = useRef<WebSocket>(); const media = useRef<MediaStream>(); const audio = useRef<AudioContext>(); const source = useRef<MediaStreamAudioSourceNode>(); const processor = useRef<ScriptProcessorNode>(); const nextAudio = useRef(0);
  const add = (line: string) => setLines((previous) => [...previous.slice(-60), line]);
  const play = (encoded: string) => { const context = audio.current; if (!context) return; const pcm = fromBase64(encoded); const buffer = context.createBuffer(1, pcm.length, RATE); buffer.copyToChannel(pcm, 0); const node = context.createBufferSource(); node.buffer = buffer; node.connect(context.destination); const at = Math.max(context.currentTime + 0.02, nextAudio.current); node.start(at); nextAudio.current = at + buffer.duration; };
  const stop = () => { processor.current?.disconnect(); source.current?.disconnect(); media.current?.getTracks().forEach((track) => track.stop()); ws.current?.close(); ws.current = undefined; processor.current = undefined; source.current = undefined; media.current = undefined; nextAudio.current = 0; setStatus("Disconnected"); };
  const start = async () => {
    try {
      setStatus("Requesting microphone…"); const microphone = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }); const context = new AudioContext(); await context.resume(); const protocol = location.protocol === "https:" ? "wss" : "ws"; const socket = new WebSocket(`${protocol}://${location.host}/v1/realtime`); ws.current = socket; media.current = microphone; audio.current = context;
      socket.onopen = () => { socket.send(JSON.stringify({ type: "session.update", event_id: crypto.randomUUID(), session: { audio: { input: { format: { type: "audio/pcm", rate: RATE } }, output: { format: { type: "audio/pcm", rate: RATE } } }, instructions, tools: [] } })); const input = context.createMediaStreamSource(microphone); const node = context.createScriptProcessor(4096, 1, 1); node.onaudioprocess = (event) => { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "input_audio_buffer.append", event_id: crypto.randomUUID(), audio: toBase64(event.inputBuffer.getChannelData(0), context.sampleRate) })); }; input.connect(node); node.connect(context.destination); source.current = input; processor.current = node; setStatus("Live — listening and speaking"); };
      socket.onmessage = ({ data }) => { const message = JSON.parse(data as string) as { type?: string; delta?: string }; if (message.type === "response.output_audio.delta" && message.delta) play(message.delta); if (message.type === "conversation.item.input_audio_transcription.delta" && message.delta) add(`You: ${message.delta}`); if (message.type === "response.output_audio_transcript.delta" && message.delta) add(`VoiceChat: ${message.delta}`); if (message.type === "input_audio_buffer.speech_started") setStatus("User speaking…"); if (message.type === "response.created") setStatus("VoiceChat replying…"); };
      socket.onerror = () => setStatus("Socket error — check Tailscale and Verda"); socket.onclose = () => setStatus("Disconnected");
    } catch (error) { setStatus(`Could not start: ${error instanceof Error ? error.message : "unknown error"}`); stop(); }
  };
  useEffect(() => stop, []);
  return <main><section className="panel"><p className="eyebrow">VOICECHAT · LOCAL CLIENT</p><h1>VoiceChat over Tailscale</h1><p className="status">{status}</p><label>System instructions<textarea value={instructions} onChange={(event) => setInstructions(event.target.value)} disabled={Boolean(ws.current)} /></label><div className="actions"><button onClick={start} disabled={Boolean(ws.current)}>Start conversation</button><button className="secondary" onClick={stop} disabled={!ws.current}>Stop</button></div></section><section className="panel transcript" aria-live="polite"><h2>Live transcript</h2>{lines.length ? lines.map((line, index) => <p key={index}>{line}</p>) : <p className="muted">Transcripts will appear here after you start.</p>}</section></main>;
}
createRoot(document.getElementById("root")!).render(<App />);
