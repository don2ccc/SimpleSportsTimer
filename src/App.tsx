import React, { useState, useEffect, useRef } from "react";
import {
  Play,
  Pause,
  RotateCcw,
  SkipForward,
  Mic,
  Volume2,
  VolumeX,
  Plus,
  Minus,
  Settings,
  Flame,
  Award,
  Clock,
  History,
  Trash2,
  Info,
  CheckCircle2,
  ChevronRight,
  ChevronDown,
  ExternalLink,
  Bookmark,
  Check,
  X
} from "lucide-react";

// Types
type WorkoutMode = "idle" | "prepare" | "work" | "rest" | "completed";

interface WorkoutPreset {
  name: string;
  workDuration: number; // in seconds
  restDuration: number; // in seconds
  totalSets: number;
  description: string;
}

interface CustomWorkoutPlan {
  id: string;
  name: string;
  workDuration: number;
  restDuration: number;
  totalSets: number;
  createdAt: number;
}

interface WorkoutLog {
  id: string;
  date: string;
  presetName: string;
  setsCompleted: number;
  totalSets: number;
  totalDuration: number; // in seconds
}

interface ActiveConfig {
  workDuration: number;
  restDuration: number;
  totalSets: number;
  selectedPreset: string;
  selectedPlanId: string | null;
}

const STORAGE_KEYS = {
  LOGS: "workout_timer_logs",
  CUSTOM_PLANS: "halo_custom_plans",
  ACTIVE_CONFIG: "halo_active_config",
  DISMISSED_SANDBOX: "dismissed_sandbox_warning"
} as const;

const MIN_WORK_SEC = 5;
const MAX_WORK_SEC = 180;
const WORK_STEP = 5;
const MIN_WORK_PERCENT = MIN_WORK_SEC / MAX_WORK_SEC;

const PRESETS: WorkoutPreset[] = [
  {
    name: "高强度间歇 (HIIT)",
    workDuration: 30,
    restDuration: 15,
    totalSets: 8,
    description: "全力冲刺 30 秒，休息 15 秒，循环 8 组"
  },
  {
    name: "经典 Tabata",
    workDuration: 20,
    restDuration: 10,
    totalSets: 8,
    description: "全力 20 秒，休息 10 秒，经典心肺训练"
  },
  {
    name: "力量训练间隔",
    workDuration: 45,
    restDuration: 45,
    totalSets: 5,
    description: "45 秒发力负重，45 秒复原，循环 5 组"
  },
  {
    name: "温和核心唤醒",
    workDuration: 40,
    restDuration: 20,
    totalSets: 4,
    description: "晨间拉伸或核心激活，循环 4 组"
  }
];

function loadInitialActiveConfig(): ActiveConfig {
  const fallback: ActiveConfig = {
    workDuration: 45,
    restDuration: 30,
    totalSets: 4,
    selectedPreset: "自定义",
    selectedPlanId: null
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.ACTIVE_CONFIG);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return {
      workDuration: typeof parsed.workDuration === "number" ? Math.max(MIN_WORK_SEC, Math.min(MAX_WORK_SEC, parsed.workDuration)) : 45,
      restDuration: typeof parsed.restDuration === "number" ? Math.max(5, Math.min(180, parsed.restDuration)) : 30,
      totalSets: typeof parsed.totalSets === "number" ? Math.max(1, Math.min(50, parsed.totalSets)) : 4,
      selectedPreset: typeof parsed.selectedPreset === "string" ? parsed.selectedPreset : "自定义",
      selectedPlanId: typeof parsed.selectedPlanId === "string" ? parsed.selectedPlanId : null
    };
  } catch {
    return fallback;
  }
}

function loadInitialCustomPlans(): CustomWorkoutPlan[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CUSTOM_PLANS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function App() {
  const initialConfig = useRef<ActiveConfig>(loadInitialActiveConfig());

  // --- STATE ---
  const [workDuration, setWorkDuration] = useState<number>(initialConfig.current.workDuration);
  const [restDuration, setRestDuration] = useState<number>(initialConfig.current.restDuration);
  const [totalSets, setTotalSets] = useState<number>(initialConfig.current.totalSets);
  const [prepDuration] = useState<number>(5);

  const [currentMode, setCurrentMode] = useState<WorkoutMode>("idle");
  const [currentSet, setCurrentSet] = useState<number>(1);
  const [timeLeft, setTimeLeft] = useState<number>(0);
  const [phaseTotalDuration, setPhaseTotalDuration] = useState<number>(0);
  const [isTimerRunning, setIsTimerRunning] = useState<boolean>(false);
  const [sessionTotalTime, setSessionTotalTime] = useState<number>(0);

  // Plans & Settings
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(true);
  const [voiceControlEnabled, setVoiceControlEnabled] = useState<boolean>(false);
  const [selectedPreset, setSelectedPreset] = useState<string>(initialConfig.current.selectedPreset);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(initialConfig.current.selectedPlanId);
  const [activeTab, setActiveTab] = useState<"plans" | "custom" | "history">("plans");

  // Custom saved plans (localStorage)
  const [customPlans, setCustomPlans] = useState<CustomWorkoutPlan[]>(loadInitialCustomPlans);
  const [newPlanName, setNewPlanName] = useState<string>("");
  const [isInlineSaving, setIsInlineSaving] = useState<boolean>(false);
  const [inlinePlanName, setInlinePlanName] = useState<string>("");
  const [planSavedNotice, setPlanSavedNotice] = useState<string | null>(null);

  // Recognition States
  const [recognitionStatus, setRecognitionStatus] = useState<"inactive" | "listening" | "error" | "unsupported">("inactive");
  const [isSpeechBlockedInIFrame, setIsSpeechBlockedInIFrame] = useState<boolean>(false);

  // History Log
  const [historyLogs, setHistoryLogs] = useState<WorkoutLog[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.LOGS);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // --- REFS FOR ACCURATE TIMER & DRAG ---
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const lastTickRef = useRef<number>(0);
  const speechActiveRef = useRef<boolean>(false);
  const isSpeakingRef = useRef<boolean>(false);
  const lastCommandTimeRef = useRef<number>(0);

  const ringRef = useRef<HTMLDivElement | null>(null);
  const [isDraggingCircle, setIsDraggingCircle] = useState<boolean>(false);
  const lastDragAngleRef = useRef<number>(0);
  const virtualPercentRef = useRef<number>(initialConfig.current.workDuration / MAX_WORK_SEC);
  const workDurationRef = useRef<number>(workDuration);

  useEffect(() => {
    workDurationRef.current = workDuration;
  }, [workDuration]);

  // Persist custom plans & active config to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.CUSTOM_PLANS, JSON.stringify(customPlans));
    } catch (e) {
      console.warn("Failed to save custom plans:", e);
    }
  }, [customPlans]);

  useEffect(() => {
    try {
      const config: ActiveConfig = {
        workDuration,
        restDuration,
        totalSets,
        selectedPreset,
        selectedPlanId
      };
      localStorage.setItem(STORAGE_KEYS.ACTIVE_CONFIG, JSON.stringify(config));
    } catch (e) {
      console.warn("Failed to save active config:", e);
    }
  }, [workDuration, restDuration, totalSets, selectedPreset, selectedPlanId]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.LOGS, JSON.stringify(historyLogs));
    } catch (e) {
      console.warn("Failed to save logs:", e);
    }
  }, [historyLogs]);

  // Check if speech is blocked due to iframe constraints
  useEffect(() => {
    try {
      const inIframe = window.self !== window.top;
      const isDismissed = localStorage.getItem(STORAGE_KEYS.DISMISSED_SANDBOX) === "true";
      setIsSpeechBlockedInIFrame(inIframe && !isDismissed);
    } catch {
      const isDismissed = localStorage.getItem(STORAGE_KEYS.DISMISSED_SANDBOX) === "true";
      setIsSpeechBlockedInIFrame(!isDismissed);
    }
  }, []);

  // --- CIRCULAR ROTARY DRAG WITH HARD STOP CLAMPING ---
  const getClockwiseAngle = (clientX: number, clientY: number, rect: DOMRect) => {
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    let angle = Math.atan2(dy, dx) + Math.PI / 2;
    if (angle < 0) angle += 2 * Math.PI;
    return { angle, dist: Math.hypot(dx, dy) };
  };

  const normalizeDelta = (delta: number) => {
    let d = delta;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return d;
  };

  const startCircleDrag = (clientX: number, clientY: number) => {
    if (isTimerRunning || (currentMode !== "idle" && currentMode !== "completed")) return;
    if (!ringRef.current) return;

    const rect = ringRef.current.getBoundingClientRect();
    const { angle, dist } = getClockwiseAngle(clientX, clientY, rect);
    if (dist < 24) return;

    if (currentMode === "completed") {
      setCurrentMode("idle");
      setSessionTotalTime(0);
    }

    const currentPercent = workDurationRef.current / MAX_WORK_SEC;
    const currentAngle = (currentPercent * 2 * Math.PI) % (2 * Math.PI);
    const diffFromKnob = Math.abs(normalizeDelta(angle - currentAngle));

    if (diffFromKnob < 0.55) {
      // Grabbed near the knob: anchor continuously without jumping
      virtualPercentRef.current = currentPercent;
    } else {
      // Tapped directly on another point of the ring
      const tappedPercent = Math.max(MIN_WORK_PERCENT, Math.min(1, angle / (2 * Math.PI)));
      virtualPercentRef.current = tappedPercent;
      const snapped = Math.max(
        MIN_WORK_SEC,
        Math.min(MAX_WORK_SEC, Math.round((tappedPercent * MAX_WORK_SEC) / WORK_STEP) * WORK_STEP)
      );
      if (snapped !== workDurationRef.current) {
        setWorkDuration(snapped);
        setSelectedPreset("自定义");
        setSelectedPlanId(null);
      }
    }

    lastDragAngleRef.current = angle;
    setIsDraggingCircle(true);
  };

  const moveCircleDrag = (clientX: number, clientY: number) => {
    if (!ringRef.current) return;
    const rect = ringRef.current.getBoundingClientRect();
    const { angle, dist } = getClockwiseAngle(clientX, clientY, rect);
    if (dist < 24) return;

    const delta = normalizeDelta(angle - lastDragAngleRef.current);
    lastDragAngleRef.current = angle;

    // Continuous unwrapped tracking prevents 5s <-> 180s wrap-around
    virtualPercentRef.current += delta / (2 * Math.PI);

    const clampedPercent = Math.max(MIN_WORK_PERCENT, Math.min(1, virtualPercentRef.current));
    const snapped = Math.max(
      MIN_WORK_SEC,
      Math.min(MAX_WORK_SEC, Math.round((clampedPercent * MAX_WORK_SEC) / WORK_STEP) * WORK_STEP)
    );

    if (snapped !== workDurationRef.current) {
      setWorkDuration(snapped);
      setSelectedPreset("自定义");
      setSelectedPlanId(null);
    }
  };

  const onMouseDownCircle = (e: React.MouseEvent) => {
    startCircleDrag(e.clientX, e.clientY);
  };

  const onTouchStartCircle = (e: React.TouchEvent) => {
    if (e.touches[0]) {
      startCircleDrag(e.touches[0].clientX, e.touches[0].clientY);
    }
  };

  useEffect(() => {
    if (!isDraggingCircle) return;

    const handleMouseMove = (e: MouseEvent) => {
      moveCircleDrag(e.clientX, e.clientY);
    };
    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches[0]) {
        e.preventDefault();
        moveCircleDrag(e.touches[0].clientX, e.touches[0].clientY);
      }
    };
    const handleUp = () => {
      setIsDraggingCircle(false);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleUp);
    window.addEventListener("touchmove", handleTouchMove, { passive: false });
    window.addEventListener("touchend", handleUp);

    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleUp);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("touchend", handleUp);
    };
  }, [isDraggingCircle]);

  // Speech Recognition instance ref
  const recognitionRef = useRef<any>(null);
  const shouldListenRef = useRef<boolean>(false);
  const audioContextRef = useRef<AudioContext | null>(null);

  // --- AUDIO SYNTHESIZER (Web Audio API) ---
  const initAudioContext = () => {
    if (!audioContextRef.current) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        audioContextRef.current = new AudioCtx();
      }
    }
  };

  const playBeep = (frequency: number, duration: number, type: "sine" | "square" | "triangle" = "sine") => {
    try {
      initAudioContext();
      const ctx = audioContextRef.current;
      if (!ctx) return;
      if (ctx.state === "suspended") ctx.resume();

      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(frequency, ctx.currentTime);
      gainNode.gain.setValueAtTime(0.12, ctx.currentTime);
      gainNode.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);

      osc.connect(gainNode);
      gainNode.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + duration);
    } catch (e) {
      console.warn("Audio Context Error: ", e);
    }
  };

  // --- TEXT TO SPEECH (TTS) ---
  const speak = (text: string) => {
    if (!voiceEnabled || !text) return;
    try {
      window.speechSynthesis.cancel();
      if (recognitionRef.current && voiceControlEnabled) {
        try {
          recognitionRef.current.abort();
        } catch {}
      }

      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "zh-CN";
      utterance.rate = 1.1;
      utterance.pitch = 1.0;
      utterance.volume = 1.0;

      const resumeASR = () => {
        speechActiveRef.current = false;
        isSpeakingRef.current = false;
        setTimeout(() => {
          if (shouldListenRef.current && voiceControlEnabled && !isSpeakingRef.current) {
            try {
              recognitionRef.current?.start();
            } catch {}
          }
        }, 400);
      };

      utterance.onstart = () => {
        speechActiveRef.current = true;
        isSpeakingRef.current = true;
      };
      utterance.onend = resumeASR;
      utterance.onerror = resumeASR;

      window.speechSynthesis.speak(utterance);
    } catch (e) {
      console.warn("Speech Synthesis Error:", e);
      isSpeakingRef.current = false;
    }
  };

  // --- SPEECH RECOGNITION (ASR) ---
  const initSpeechRecognition = () => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setRecognitionStatus("unsupported");
      return;
    }

    try {
      const rec = new SpeechRecognition();
      const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
      rec.continuous = !isMobile;
      rec.interimResults = true;
      rec.lang = "zh-CN";

      rec.onstart = () => setRecognitionStatus("listening");

      rec.onresult = (event: any) => {
        let combinedInterim = "";
        let combinedFinal = "";

        for (let i = event.resultIndex; i < event.results.length; ++i) {
          const text = event.results[i][0].transcript;
          if (event.results[i].isFinal) combinedFinal += text;
          else combinedInterim += text;
        }

        const activeText = (combinedInterim || combinedFinal).trim().toLowerCase();
        if (activeText) handleVoiceCommand(activeText);
      };

      rec.onerror = (event: any) => {
        console.warn("Speech recognition error:", event.error);
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          setRecognitionStatus("error");
        }
      };

      rec.onend = () => {
        if (shouldListenRef.current && voiceControlEnabled && !isSpeakingRef.current) {
          setTimeout(() => {
            try {
              if (shouldListenRef.current && voiceControlEnabled && !isSpeakingRef.current) {
                recognitionRef.current?.start();
              }
            } catch {}
          }, 350);
        } else if (!voiceControlEnabled) {
          setRecognitionStatus("inactive");
        }
      };

      recognitionRef.current = rec;
    } catch (err) {
      console.error("ASR setup failed:", err);
      setRecognitionStatus("unsupported");
    }
  };

  useEffect(() => {
    if (voiceControlEnabled) {
      shouldListenRef.current = true;
      if (!recognitionRef.current) initSpeechRecognition();

      if (recognitionRef.current && recognitionStatus !== "listening") {
        try {
          recognitionRef.current.start();
          speak("语音助理已就位");
        } catch (err) {
          console.warn("Failed to boot speech:", err);
        }
      }
    } else {
      shouldListenRef.current = false;
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {}
      }
      setRecognitionStatus("inactive");
    }
  }, [voiceControlEnabled]);

  const handleVoiceCommand = (rawText: string) => {
    const cleanCmd = rawText.replace(/[。，？！.?! 、]/g, "").trim();
    if (!cleanCmd) return;

    const now = Date.now();
    if (now - lastCommandTimeRef.current < 1200) return;

    const isStart = /开始|走起|运动|计时|继续|跑|go|start|resume/i.test(cleanCmd);
    const isPause = /暂停|等一下|停|停止|pause|stop/i.test(cleanCmd);
    const isNext = /下一组|下一节|跳过|完成|搞定|next|skip|done/i.test(cleanCmd);
    const isReset = /重新开始|重置|取消|清空|restart|reset/i.test(cleanCmd);
    const isReady = /准备好了|我准备好了|准备|ready/i.test(cleanCmd);

    if (isStart) {
      lastCommandTimeRef.current = now;
      triggerStart();
      speak("开始");
    } else if (isPause) {
      lastCommandTimeRef.current = now;
      triggerPause();
      speak("已暂停");
    } else if (isNext) {
      lastCommandTimeRef.current = now;
      triggerSkip();
    } else if (isReset) {
      lastCommandTimeRef.current = now;
      triggerReset();
      speak("已重置");
    } else if (isReady) {
      lastCommandTimeRef.current = now;
      if (currentMode === "idle") {
        triggerStart();
        speak("准备倒计时");
      } else if (currentMode === "prepare") {
        startWorkoutPhase(1);
      }
    }
  };

  // --- CORE TIMER MANAGEMENT ---
  const clearActiveTimer = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const triggerSkip = () => {
    if (currentMode === "idle") return;

    if (currentMode === "prepare") {
      speak("跳过准备，进入第一组");
      startWorkoutPhase(1);
    } else if (currentMode === "work") {
      speak(`第 ${currentSet} 组提前结束`);
      if (currentSet < totalSets) startRestPhase(currentSet);
      else completeSession();
    } else if (currentMode === "rest") {
      const nextS = currentSet + 1;
      speak(`跳过休息，进入第 ${nextS} 组`);
      startWorkoutPhase(nextS);
    }
  };

  const startWorkoutPhase = (setNum: number) => {
    clearActiveTimer();
    setCurrentMode("work");
    setCurrentSet(setNum);
    setTimeLeft(workDuration);
    setPhaseTotalDuration(workDuration);
    setIsTimerRunning(true);
    speak(`开始第 ${setNum} 组，运动 ${workDuration} 秒`);
    lastTickRef.current = Date.now();
  };

  const startRestPhase = (finishedSet: number) => {
    clearActiveTimer();
    setCurrentMode("rest");
    setCurrentSet(finishedSet);
    setTimeLeft(restDuration);
    setPhaseTotalDuration(restDuration);
    setIsTimerRunning(true);
    speak(`休息 ${restDuration} 秒`);
    lastTickRef.current = Date.now();
  };

  const startPreparePhase = () => {
    clearActiveTimer();
    setCurrentMode("prepare");
    setCurrentSet(1);
    setTimeLeft(prepDuration);
    setPhaseTotalDuration(prepDuration);
    setIsTimerRunning(true);
    speak(`准备，五秒倒计时`);
    lastTickRef.current = Date.now();
  };

  const completeSession = () => {
    clearActiveTimer();
    setCurrentMode("completed");
    setIsTimerRunning(false);
    speak(`锻炼完成！共完成 ${totalSets} 组，累计总时长 ${formatMinutesAndSeconds(sessionTotalTime)}。`);

    const log: WorkoutLog = {
      id: Date.now().toString(),
      date: new Date().toLocaleDateString("zh-CN", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit"
      }),
      presetName: selectedPreset,
      setsCompleted: totalSets,
      totalSets,
      totalDuration: sessionTotalTime
    };

    setHistoryLogs((prev) => [log, ...prev]);
  };

  const triggerStart = () => {
    initAudioContext();
    setIsInlineSaving(false);
    if (currentMode === "idle" || currentMode === "completed") {
      setSessionTotalTime(0);
      startPreparePhase();
    } else {
      setIsTimerRunning(true);
      lastTickRef.current = Date.now();
    }
  };

  const triggerPause = () => {
    setIsTimerRunning(false);
    clearActiveTimer();
  };

  const triggerReset = () => {
    clearActiveTimer();
    setCurrentMode("idle");
    setCurrentSet(1);
    setTimeLeft(0);
    setPhaseTotalDuration(0);
    setIsTimerRunning(false);
    setSessionTotalTime(0);
  };

  useEffect(() => {
    if (!isTimerRunning) {
      clearActiveTimer();
      return;
    }

    lastTickRef.current = Date.now();

    timerRef.current = setInterval(() => {
      const now = Date.now();
      const elapsedMs = now - lastTickRef.current;

      if (elapsedMs >= 1000) {
        const secondsToSub = Math.floor(elapsedMs / 1000);
        lastTickRef.current = now - (elapsedMs % 1000);

        setSessionTotalTime((prev) => prev + secondsToSub);

        setTimeLeft((prevVal) => {
          const newVal = Math.max(0, prevVal - secondsToSub);

          if (newVal > 0 && newVal <= 3) {
            playBeep(880, 0.08, "sine");
            speak(newVal.toString());
          }

          if (newVal === 0) {
            playBeep(1440, 0.25, "sine");
            clearActiveTimer();

            setTimeout(() => {
              if (currentMode === "prepare") {
                startWorkoutPhase(1);
              } else if (currentMode === "work") {
                if (currentSet < totalSets) startRestPhase(currentSet);
                else completeSession();
              } else if (currentMode === "rest") {
                startWorkoutPhase(currentSet + 1);
              }
            }, 120);
          }

          return newVal;
        });
      }
    }, 100);

    return () => clearActiveTimer();
  }, [isTimerRunning, currentMode, currentSet, workDuration, restDuration, totalSets]);

  // --- PLAN & PRESET ACTIONS ---
  const applyPlan = (plan: {
    id?: string;
    name: string;
    workDuration: number;
    restDuration: number;
    totalSets: number;
  }) => {
    if (isTimerRunning || (currentMode !== "idle" && currentMode !== "completed")) {
      triggerReset();
    } else if (currentMode === "completed") {
      setCurrentMode("idle");
      setSessionTotalTime(0);
    }
    setWorkDuration(plan.workDuration);
    setRestDuration(plan.restDuration);
    setTotalSets(plan.totalSets);
    setSelectedPreset(plan.name);
    setSelectedPlanId(plan.id ?? null);
    setIsInlineSaving(false);
    setIsSettingsOpen(false);
  };

  const saveCustomPlan = (rawName: string) => {
    const trimmed = rawName.trim();
    const finalName = trimmed || `自定义 ${workDuration}s/${restDuration}s · ${totalSets}组`;

    const newPlan: CustomWorkoutPlan = {
      id: `plan_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: finalName,
      workDuration,
      restDuration,
      totalSets,
      createdAt: Date.now()
    };

    setCustomPlans((prev) => [newPlan, ...prev]);
    setSelectedPreset(newPlan.name);
    setSelectedPlanId(newPlan.id);
    setNewPlanName("");
    setInlinePlanName("");
    setIsInlineSaving(false);
    setPlanSavedNotice(newPlan.name);
    setTimeout(() => {
      setPlanSavedNotice((curr) => (curr === newPlan.name ? null : curr));
    }, 2200);
  };

  const deleteCustomPlan = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setCustomPlans((prev) => prev.filter((p) => p.id !== id));
    if (selectedPlanId === id) {
      setSelectedPlanId(null);
      setSelectedPreset("自定义");
    }
  };

  // Value formatting utilities
  const formatTime = (seconds: number) => {
    const min = Math.floor(seconds / 60);
    const sec = seconds % 60;
    return `${min.toString().padStart(2, "0")}:${sec.toString().padStart(2, "0")}`;
  };

  const formatMinutesAndSeconds = (seconds: number) => {
    if (seconds < 60) return `${seconds}秒`;
    const min = Math.floor(seconds / 60);
    const sec = seconds % 60;
    return sec === 0 ? `${min}分钟` : `${min}分${sec}秒`;
  };

  const handleCustomDurationChange = (type: "work" | "rest" | "sets", increment: boolean) => {
    setSelectedPreset("自定义");
    setSelectedPlanId(null);
    if (type === "work") {
      setWorkDuration((prev) => Math.max(MIN_WORK_SEC, Math.min(MAX_WORK_SEC, prev + (increment ? 5 : -5))));
    } else if (type === "rest") {
      setRestDuration((prev) => Math.max(5, Math.min(180, prev + (increment ? 5 : -5))));
    } else {
      setTotalSets((prev) => Math.max(1, Math.min(50, prev + (increment ? 1 : -1))));
    }
  };

  const deleteLog = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setHistoryLogs((prev) => prev.filter((log) => log.id !== id));
  };

  const clearAllLogs = () => {
    setHistoryLogs([]);
  };

  // Apple-grade Color/Style mappings based on state
  const getAppleThemeStyles = () => {
    switch (currentMode) {
      case "prepare":
        return {
          ringColor: "text-[#007AFF]",
          badgeColor: "bg-[#007AFF] text-white",
          labelText: "准备",
          themeTint: "#007AFF"
        };
      case "work":
        return {
          ringColor: "text-[#FF9500]",
          badgeColor: "bg-[#FF9500] text-white",
          labelText: "运动",
          themeTint: "#FF9500"
        };
      case "rest":
        return {
          ringColor: "text-[#34C759]",
          badgeColor: "bg-[#34C759] text-white",
          labelText: "休息",
          themeTint: "#34C759"
        };
      case "completed":
        return {
          ringColor: "text-[#FF2D55]",
          badgeColor: "bg-[#FF2D55] text-white",
          labelText: "完成",
          themeTint: "#FF2D55"
        };
      default:
        return {
          ringColor: "text-[#007AFF]",
          badgeColor: "bg-[#8E8E93] text-white",
          labelText: "就绪",
          themeTint: "#007AFF"
        };
    }
  };

  const appleStyle = getAppleThemeStyles();
  const progressPercentage = phaseTotalDuration > 0 ? (timeLeft / phaseTotalDuration) * 100 : 0;

  // Mathematical stroke calculations in unified 256x256 viewBox
  const strokeRadius = 96;
  const strokeCircumference = 2 * Math.PI * strokeRadius;
  const strokeDashoffset = strokeCircumference * (1 - progressPercentage / 100);

  const isRingInteractive = (currentMode === "idle" || currentMode === "completed") && !isTimerRunning;
  const currentPercent =
    currentMode === "idle" || currentMode === "completed"
      ? workDuration / MAX_WORK_SEC
      : phaseTotalDuration > 0
      ? timeLeft / phaseTotalDuration
      : 0;

  // In SVG rotated -90deg, angle 0 is 12 o'clock and increases clockwise
  const knobAngle = currentPercent * 2 * Math.PI;
  const knobX = 128 + strokeRadius * Math.cos(knobAngle);
  const knobY = 128 + strokeRadius * Math.sin(knobAngle);

  return (
    <div className="min-h-screen bg-[#F2F2F7] flex flex-col items-center justify-between font-sans text-[#1C1C1E] antialiased">
      {/* 1. COMPACT APP BAR */}
      <header className="w-full max-w-4xl px-4 sm:px-6 pt-5 pb-4 flex items-center justify-between gap-4 border-b border-[#E5E5EA]/70 bg-[#F2F2F7]">
        <div className="flex items-center gap-3 shrink-0">
          <div className="h-10 w-10 rounded-[12px] bg-[#007AFF] flex items-center justify-center text-white shadow-[0_4px_12px_rgba(0,122,255,0.25)] shrink-0">
            <Flame className="h-5 w-5" strokeWidth={2} />
          </div>
          <h1 className="text-xl sm:text-2xl font-black text-[#1C1C1E] tracking-tight whitespace-nowrap" id="header-app-name">
            Halo!
          </h1>
        </div>

        {/* Action controls */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => {
              const newVal = !voiceEnabled;
              setVoiceEnabled(newVal);
              if (newVal) speak("语音开启");
            }}
            className={`h-11 w-11 rounded-full flex items-center justify-center border transition-colors duration-150 shrink-0 ${
              voiceEnabled
                ? "bg-white text-[#34C759] border-[#E5E5EA] shadow-[0_2px_8px_rgba(0,0,0,0.04)]"
                : "bg-white/60 text-[#8E8E93] border-transparent"
            }`}
            title={voiceEnabled ? "关闭语音播报" : "开启语音播报"}
            id="tts-audio-switch"
          >
            {voiceEnabled ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />}
          </button>

          <button
            onClick={() => setVoiceControlEnabled(!voiceControlEnabled)}
            className={`h-11 min-w-[44px] px-3 sm:px-3.5 rounded-full flex items-center justify-center gap-2 border transition-colors duration-150 shrink-0 whitespace-nowrap ${
              voiceControlEnabled
                ? "bg-[#34C759]/10 text-[#1C1C1E] border-[#34C759]/30"
                : "bg-white text-[#1C1C1E] border-[#E5E5EA] shadow-[0_2px_8px_rgba(0,0,0,0.04)]"
            }`}
            id="asr-microphone-switch"
            title={voiceControlEnabled ? "关闭语音控制" : "开启语音控制"}
          >
            <Mic className={`h-4.5 w-4.5 shrink-0 ${voiceControlEnabled ? "text-[#34C759]" : "text-[#007AFF]"}`} />
            <span className="text-xs font-semibold hidden sm:inline">
              {voiceControlEnabled ? "语音开启" : "语音控制"}
            </span>
          </button>

          <button
            onClick={() => setIsSettingsOpen(true)}
            className="h-11 min-w-[44px] px-3 sm:px-4 rounded-full flex items-center justify-center gap-1.5 border bg-white hover:bg-[#F2F2F7] text-[#1C1C1E] border-[#E5E5EA] transition-colors duration-150 shadow-[0_2px_8px_rgba(0,0,0,0.04)] active:scale-95 font-bold text-xs shrink-0 whitespace-nowrap"
            id="open-configuration-btn"
          >
            <Settings className="h-4.5 w-4.5 text-[#007AFF] shrink-0" />
            <span className="hidden sm:inline">方案与配置</span>
          </button>
        </div>
      </header>

      {/* 2. MAIN WORKOUT CENTRAL STAGE */}
      <main className="w-full max-w-4xl px-4 sm:px-6 flex-1 flex flex-col justify-center items-center py-4">
        {/* Sandbox warning (compact & dismissible) */}
        {isSpeechBlockedInIFrame && (
          <div className="w-full max-w-md bg-white border border-[#E5E5EA] rounded-2xl px-4 py-3 mb-4 flex items-center justify-between gap-3 shadow-[0_2px_10px_rgba(0,0,0,0.02)]">
            <div className="flex items-center gap-2.5 min-w-0">
              <Info className="h-4 w-4 text-[#FF9500] shrink-0" />
              <span className="text-xs text-[#3A3A3C] truncate">预览环境可能限制麦克风，建议新窗口打开</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1.5 rounded-lg bg-[#007AFF] text-white text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap"
                id="new-window-link"
              >
                <ExternalLink className="h-3 w-3" />
                <span>打开</span>
              </a>
              <button
                onClick={() => {
                  try {
                    localStorage.setItem(STORAGE_KEYS.DISMISSED_SANDBOX, "true");
                  } catch {}
                  setIsSpeechBlockedInIFrame(false);
                }}
                className="h-8 w-8 flex items-center justify-center rounded-lg text-[#8E8E93] hover:text-[#1C1C1E]"
                title="关闭"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        <div className="w-full max-w-md flex flex-col justify-center items-center" id="halo-timer-stage">
          <div
            className="w-full bg-white border border-[#E5E5EA]/70 rounded-[36px] p-6 sm:p-9 flex flex-col items-center justify-center shadow-[0_12px_40px_rgba(0,0,0,0.04)] relative overflow-hidden"
            id="apple-timer-card"
          >
            {/* Subtle top ambient tint */}
            <div
              className="absolute top-0 left-0 right-0 h-40 opacity-[0.05] transition-opacity duration-300 pointer-events-none"
              style={{ backgroundImage: `linear-gradient(to bottom, ${appleStyle.themeTint}, transparent)` }}
            />

            {/* Card Top Row: Plan Selector & State */}
            <div className="w-full flex justify-between items-center gap-2 min-h-[36px] mb-2 relative z-10">
              <button
                onClick={() => {
                  setActiveTab("plans");
                  setIsSettingsOpen(true);
                }}
                className="flex items-center gap-1 text-xs font-bold text-[#636366] hover:text-[#1C1C1E] transition-colors py-1.5 pr-2 rounded-lg min-w-0"
                title="切换训练方案"
                id="plan-selector-trigger"
              >
                <span className="truncate">{selectedPreset}</span>
                <ChevronDown className="h-3.5 w-3.5 text-[#8E8E93] shrink-0" />
              </button>

              <div className="flex items-center gap-2 shrink-0">
                {isRingInteractive && selectedPreset === "自定义" && !isInlineSaving && (
                  <button
                    onClick={() => {
                      setInlinePlanName("");
                      setIsInlineSaving(true);
                    }}
                    className="text-xs font-semibold text-[#007AFF] hover:text-[#0051B3] px-2.5 py-1.5 rounded-lg hover:bg-[#007AFF]/8 transition-colors flex items-center gap-1 whitespace-nowrap"
                    id="quick-save-plan-btn"
                  >
                    <Bookmark className="h-3.5 w-3.5" />
                    <span>保存方案</span>
                  </button>
                )}

                {planSavedNotice && (
                  <span className="text-xs font-semibold text-[#34C759] flex items-center gap-1 whitespace-nowrap">
                    <Check className="h-3.5 w-3.5" />
                    已保存
                  </span>
                )}

                {currentMode !== "idle" && (
                  <span className="text-xs font-semibold text-[#636366] tabular-nums whitespace-nowrap">
                    {appleStyle.labelText} · 第 {currentSet}/{totalSets} 组
                  </span>
                )}
              </div>
            </div>

            {/* Inline Quick Save Input (only when user clicks "保存方案" on main card) */}
            {isInlineSaving && isRingInteractive && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  saveCustomPlan(inlinePlanName);
                }}
                className="w-full flex items-center gap-2 mb-3 bg-[#F2F2F7] p-1.5 rounded-xl relative z-10"
              >
                <input
                  type="text"
                  value={inlinePlanName}
                  onChange={(e) => setInlinePlanName(e.target.value)}
                  placeholder={`方案名称（如：${workDuration}s 间歇）`}
                  autoFocus
                  maxLength={24}
                  className="flex-1 min-w-0 bg-white text-xs text-[#1C1C1E] px-3 py-2 rounded-lg border border-[#E5E5EA] focus:outline-none focus:border-[#007AFF]"
                  id="inline-plan-name-input"
                />
                <button
                  type="submit"
                  className="h-8 px-3 rounded-lg bg-[#007AFF] text-white text-xs font-bold shrink-0 hover:bg-[#0066D6] transition-colors"
                  id="inline-plan-save-confirm"
                >
                  保存
                </button>
                <button
                  type="button"
                  onClick={() => setIsInlineSaving(false)}
                  className="h-8 w-8 rounded-lg text-[#8E8E93] hover:text-[#1C1C1E] flex items-center justify-center shrink-0"
                  aria-label="取消"
                >
                  <X className="h-4 w-4" />
                </button>
              </form>
            )}

            {/* Main Interactive Timer Ring */}
            <div
              ref={ringRef}
              onMouseDown={onMouseDownCircle}
              onTouchStart={onTouchStartCircle}
              className={`relative w-64 h-64 sm:w-72 sm:h-72 flex items-center justify-center my-4 select-none touch-none ${
                isRingInteractive ? "cursor-grab active:cursor-grabbing" : ""
              }`}
              id="ring-container"
            >
              <svg viewBox="0 0 256 256" className="absolute inset-0 w-full h-full transform -rotate-90">
                <defs>
                  <filter id="knob-shadow" x="-30%" y="-30%" width="160%" height="160%">
                    <feDropShadow dx="0" dy="2" stdDeviation="2.5" floodOpacity="0.22" />
                  </filter>
                </defs>

                {/* Track */}
                <circle
                  cx="128"
                  cy="128"
                  r={strokeRadius}
                  className="stroke-[#E5E5EA]/60 fill-transparent"
                  strokeWidth="6"
                />

                {/* Active Arc */}
                {isTimerRunning || currentMode !== "idle" ? (
                  <circle
                    cx="128"
                    cy="128"
                    r={strokeRadius}
                    className={`fill-transparent ${appleStyle.ringColor} transition-[stroke-dashoffset] duration-200`}
                    strokeWidth="6"
                    strokeDasharray={strokeCircumference}
                    strokeDashoffset={strokeDashoffset}
                    strokeLinecap="round"
                  />
                ) : (
                  <circle
                    cx="128"
                    cy="128"
                    r={strokeRadius}
                    className="fill-transparent stroke-[#007AFF]"
                    strokeWidth="6"
                    strokeDasharray={strokeCircumference}
                    strokeDashoffset={strokeCircumference * (1 - workDuration / MAX_WORK_SEC)}
                    strokeLinecap="round"
                  />
                )}

                {/* Rotary Knob */}
                <circle
                  cx={knobX}
                  cy={knobY}
                  r={isDraggingCircle ? "10.5" : "9"}
                  className={
                    isRingInteractive
                      ? "fill-white stroke-[#007AFF] stroke-[3.5] transition-[r] duration-150"
                      : "fill-white stroke-[#E5E5EA] stroke-[1.5]"
                  }
                  filter="url(#knob-shadow)"
                />
              </svg>

              {/* Center Typography */}
              <div className="absolute flex flex-col items-center justify-center text-center pointer-events-none">
                {currentMode === "idle" ? (
                  <div className="flex flex-col items-center">
                    <span className="text-6xl sm:text-7xl font-extrabold tracking-tighter text-[#1C1C1E] font-mono tabular-nums">
                      {workDuration}
                    </span>
                    <span className="text-[11px] font-bold text-[#8E8E93] tracking-widest uppercase mt-1.5">
                      SEC
                    </span>
                  </div>
                ) : currentMode === "completed" ? (
                  <div className="flex flex-col items-center px-4">
                    <Award className="h-6 w-6 text-[#34C759] mb-1.5" />
                    <span className="text-2xl font-black text-[#1C1C1E] tracking-tight">已完成</span>
                    <span className="text-[11px] text-[#8E8E93] mt-1 font-semibold tabular-nums">
                      {totalSets} 组 · {formatMinutesAndSeconds(sessionTotalTime)}
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-col items-center">
                    <span className="text-7xl sm:text-8xl font-extrabold tracking-tighter text-[#1C1C1E] font-mono tabular-nums">
                      {timeLeft}
                    </span>
                    <span className="text-[11px] font-bold text-[#8E8E93] uppercase tracking-widest mt-1.5">
                      {currentMode === "work" ? "WORK" : currentMode === "rest" ? "REST" : "PREP"}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Compact Stats Row (Restrained, zero clutter) */}
            <div className="w-full grid grid-cols-3 gap-2 border-t border-[#F2F2F7] pt-5 mt-2">
              <div className="text-center">
                <span className="text-[11px] font-semibold text-[#8E8E93] block mb-0.5">休息</span>
                <span className="text-base font-bold text-[#1C1C1E] font-mono tabular-nums">{restDuration}s</span>
              </div>
              <div className="text-center border-x border-[#F2F2F7]">
                <span className="text-[11px] font-semibold text-[#8E8E93] block mb-0.5">组数</span>
                <span className="text-base font-bold text-[#1C1C1E] font-mono tabular-nums" id="apple-total-sets">
                  {totalSets} 组
                </span>
              </div>
              <div className="text-center">
                <span className="text-[11px] font-semibold text-[#8E8E93] block mb-0.5">累计</span>
                <span className="text-base font-bold text-[#1C1C1E] font-mono tabular-nums" id="apple-total-duration">
                  {formatTime(sessionTotalTime)}
                </span>
              </div>
            </div>

            {/* Action Controls */}
            <div className="w-full flex items-center justify-center gap-4 mt-7">
              <button
                onClick={triggerReset}
                disabled={currentMode === "idle"}
                className={`h-12 w-12 rounded-full border flex items-center justify-center transition-all duration-150 ${
                  currentMode === "idle"
                    ? "bg-[#F2F2F7] text-[#D1D1D6] border-transparent cursor-not-allowed"
                    : "bg-white text-[#1C1C1E] border-[#E5E5EA] hover:bg-[#F2F2F7] active:scale-95 shadow-sm"
                }`}
                title="重置"
                id="apple-reset-btn"
              >
                <RotateCcw className="h-5 w-5" />
              </button>

              <button
                onClick={isTimerRunning ? triggerPause : triggerStart}
                className={`flex-1 max-w-[200px] h-14 rounded-full text-white font-extrabold flex items-center justify-center gap-2 transition-all duration-150 active:scale-95 shadow-md whitespace-nowrap ${
                  isTimerRunning
                    ? "bg-[#1C1C1E] hover:bg-[#2C2C2E] shadow-[0_4px_16px_rgba(28,28,30,0.15)]"
                    : "bg-[#007AFF] hover:bg-[#0072E3] shadow-[0_4px_16px_rgba(0,122,255,0.25)]"
                }`}
                id="apple-play-btn"
              >
                {isTimerRunning ? (
                  <>
                    <Pause className="h-4.5 w-4.5 fill-white" />
                    <span>暂停</span>
                  </>
                ) : (
                  <>
                    <Play className="h-4.5 w-4.5 fill-white" />
                    <span>{currentMode === "completed" ? "再来一次" : currentMode === "idle" ? "开始" : "继续"}</span>
                  </>
                )}
              </button>

              <button
                onClick={triggerSkip}
                disabled={currentMode === "idle" || currentMode === "completed"}
                className={`h-12 w-12 rounded-full border flex items-center justify-center transition-all duration-150 ${
                  currentMode === "idle" || currentMode === "completed"
                    ? "bg-[#F2F2F7] text-[#D1D1D6] border-transparent cursor-not-allowed"
                    : "bg-white text-[#1C1C1E] border-[#E5E5EA] hover:bg-[#F2F2F7] active:scale-95 shadow-sm"
                }`}
                title="跳过"
                id="apple-skip-btn"
              >
                <SkipForward className="h-5 w-5" />
              </button>
            </div>
          </div>
        </div>
      </main>

      {/* 3. BOTTOM SHEET: PLANS / CUSTOM / HISTORY */}
      {isSettingsOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-sm transition-opacity duration-200"
            onClick={() => setIsSettingsOpen(false)}
          />

          <div
            className="relative w-full max-w-xl bg-white rounded-t-[32px] shadow-[0_-12px_40px_rgba(0,0,0,0.12)] border-t border-[#E5E5EA] flex flex-col max-h-[88vh] z-50 overflow-hidden"
            id="halo-configuration-sheet"
          >
            <div className="w-10 h-1.5 bg-[#E5E5EA] rounded-full mx-auto my-3 shrink-0" />

            <div className="px-6 pb-3 flex items-center justify-between border-b border-[#F2F2F7]">
              <h3 className="text-lg font-black text-[#1C1C1E]">方案与参数</h3>
              <button
                onClick={() => setIsSettingsOpen(false)}
                className="h-10 w-10 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[#8E8E93] hover:text-[#1C1C1E] flex items-center justify-center transition-colors"
                aria-label="关闭"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Segmented Control */}
            <div className="px-6 py-3.5 bg-white shrink-0">
              <div className="bg-[#F2F2F7] p-1 rounded-xl flex items-center">
                <button
                  onClick={() => setActiveTab("plans")}
                  className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all whitespace-nowrap ${
                    activeTab === "plans"
                      ? "bg-white text-[#1C1C1E] shadow-[0_2px_8px_rgba(0,0,0,0.06)]"
                      : "text-[#8E8E93] hover:text-[#1C1C1E]"
                  }`}
                  id="apple-tab-presets"
                >
                  训练方案
                </button>
                <button
                  onClick={() => setActiveTab("custom")}
                  className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all whitespace-nowrap ${
                    activeTab === "custom"
                      ? "bg-white text-[#1C1C1E] shadow-[0_2px_8px_rgba(0,0,0,0.06)]"
                      : "text-[#8E8E93] hover:text-[#1C1C1E]"
                  }`}
                  id="apple-tab-custom"
                >
                  参数调整
                </button>
                <button
                  onClick={() => setActiveTab("history")}
                  className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1 whitespace-nowrap ${
                    activeTab === "history"
                      ? "bg-white text-[#1C1C1E] shadow-[0_2px_8px_rgba(0,0,0,0.06)]"
                      : "text-[#8E8E93] hover:text-[#1C1C1E]"
                  }`}
                  id="apple-tab-history"
                >
                  <History className="h-3.5 w-3.5" />
                  <span>历史记录</span>
                </button>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-6 pb-6 space-y-6">
              {/* TAB 1: PLANS (My Saved Custom Plans + Built-in Presets) */}
              {activeTab === "plans" && (
                <div className="space-y-6" id="apple-presets-container">
                  {/* Saved Custom Plans */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#8E8E93]">我的自定义方案</span>
                      <button
                        onClick={() => setActiveTab("custom")}
                        className="text-xs font-semibold text-[#007AFF] hover:underline flex items-center gap-1"
                        id="goto-create-plan-btn"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>新建方案</span>
                      </button>
                    </div>

                    {customPlans.length === 0 ? (
                      <div className="bg-[#F2F2F7]/50 border border-[#E5E5EA]/60 rounded-2xl p-4 flex items-center justify-between gap-3">
                        <span className="text-xs text-[#8E8E93]">暂无本地保存的方案</span>
                        <button
                          onClick={() => setActiveTab("custom")}
                          className="px-3 py-1.5 rounded-lg bg-white border border-[#E5E5EA] text-xs font-semibold text-[#1C1C1E] hover:bg-[#F2F2F7] transition-colors shrink-0"
                        >
                          去创建
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {customPlans.map((plan) => {
                          const isSelected = selectedPlanId === plan.id;
                          return (
                            <div
                              key={plan.id}
                              onClick={() => applyPlan(plan)}
                              role="button"
                              tabIndex={0}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  applyPlan(plan);
                                }
                              }}
                              className={`text-left p-3.5 rounded-2xl border transition-colors duration-150 flex items-center justify-between gap-2 cursor-pointer ${
                                isSelected
                                  ? "bg-[#007AFF]/6 border-[#007AFF]/35"
                                  : "bg-white border-[#E5E5EA]/80 hover:bg-[#F2F2F7]/70"
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="font-bold text-sm text-[#1C1C1E] truncate">{plan.name}</div>
                                <div className="text-xs text-[#636366] mt-1 font-mono tabular-nums">
                                  运动 {plan.workDuration}s · 休息 {plan.restDuration}s · {plan.totalSets}组
                                </div>
                              </div>
                              <button
                                onClick={(e) => deleteCustomPlan(plan.id, e)}
                                className="h-9 w-9 rounded-full text-[#AEAEB2] hover:text-[#FF3B30] hover:bg-[#FF3B30]/10 flex items-center justify-center transition-colors shrink-0"
                                title="删除方案"
                                aria-label={`删除 ${plan.name}`}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Built-in Presets */}
                  <div className="space-y-2.5">
                    <span className="text-xs font-bold text-[#8E8E93] block">经典方案</span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {PRESETS.map((preset) => {
                        const isSelected = !selectedPlanId && selectedPreset === preset.name;
                        return (
                          <button
                            key={preset.name}
                            onClick={() => applyPlan(preset)}
                            className={`text-left p-3.5 rounded-2xl border transition-colors duration-150 flex items-center justify-between gap-2 group ${
                              isSelected
                                ? "bg-[#007AFF]/6 border-[#007AFF]/35"
                                : "bg-white border-[#E5E5EA]/80 hover:bg-[#F2F2F7]/70"
                            }`}
                          >
                            <div className="flex-1 min-w-0">
                              <div className="font-bold text-sm text-[#1C1C1E] group-hover:text-[#007AFF] transition-colors truncate">
                                {preset.name}
                              </div>
                              <div className="text-xs text-[#636366] mt-1 font-mono tabular-nums">
                                运动 {preset.workDuration}s · 休息 {preset.restDuration}s · {preset.totalSets}组
                              </div>
                            </div>
                            <ChevronRight className="h-4 w-4 text-[#C7C7CC] group-hover:text-[#007AFF] transition-colors shrink-0" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: CUSTOM ADJUSTERS + SAVE AS LOCAL PLAN */}
              {activeTab === "custom" && (
                <div className="space-y-4" id="apple-custom-panel">
                  {/* Work duration */}
                  <div className="bg-[#F2F2F7]/60 rounded-2xl p-4 border border-[#E5E5EA]/50">
                    <div className="flex justify-between items-center mb-2">
                      <span className="text-xs font-bold text-[#1C1C1E]">单组运动</span>
                      <span className="text-sm font-extrabold text-[#007AFF] font-mono tabular-nums">
                        {workDuration} 秒
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() => handleCustomDurationChange("work", false)}
                        className="h-10 w-10 rounded-full bg-white border border-[#E5E5EA] flex items-center justify-center text-[#1C1C1E] active:scale-95 transition-transform shadow-sm shrink-0"
                        aria-label="减少运动时间"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <input
                        type="range"
                        min={MIN_WORK_SEC}
                        max={MAX_WORK_SEC}
                        step={WORK_STEP}
                        value={workDuration}
                        onChange={(e) => {
                          setSelectedPreset("自定义");
                          setSelectedPlanId(null);
                          setWorkDuration(parseInt(e.target.value, 10));
                        }}
                        className="flex-1 accent-[#007AFF] h-1.5 rounded-lg appearance-none bg-[#E5E5EA] cursor-pointer"
                        id="work-duration-slider"
                      />
                      <button
                        onClick={() => handleCustomDurationChange("work", true)}
                        className="h-10 w-10 rounded-full bg-white border border-[#E5E5EA] flex items-center justify-center text-[#1C1C1E] active:scale-95 transition-transform shadow-sm shrink-0"
                        aria-label="增加运动时间"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Rest duration */}
                  <div className="bg-[#F2F2F7]/60 rounded-2xl p-4 border border-[#E5E5EA]/50">
                    <div className="flex justify-between items-center mb-2">
                      <span className="text-xs font-bold text-[#1C1C1E]">单组休息</span>
                      <span className="text-sm font-extrabold text-[#34C759] font-mono tabular-nums">
                        {restDuration} 秒
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() => handleCustomDurationChange("rest", false)}
                        className="h-10 w-10 rounded-full bg-white border border-[#E5E5EA] flex items-center justify-center text-[#1C1C1E] active:scale-95 transition-transform shadow-sm shrink-0"
                        aria-label="减少休息时间"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <input
                        type="range"
                        min="5"
                        max="180"
                        step="5"
                        value={restDuration}
                        onChange={(e) => {
                          setSelectedPreset("自定义");
                          setSelectedPlanId(null);
                          setRestDuration(parseInt(e.target.value, 10));
                        }}
                        className="flex-1 accent-[#34C759] h-1.5 rounded-lg appearance-none bg-[#E5E5EA] cursor-pointer"
                        id="rest-duration-slider"
                      />
                      <button
                        onClick={() => handleCustomDurationChange("rest", true)}
                        className="h-10 w-10 rounded-full bg-white border border-[#E5E5EA] flex items-center justify-center text-[#1C1C1E] active:scale-95 transition-transform shadow-sm shrink-0"
                        aria-label="增加休息时间"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Total Sets */}
                  <div className="bg-[#F2F2F7]/60 rounded-2xl p-4 border border-[#E5E5EA]/50">
                    <div className="flex justify-between items-center mb-2">
                      <span className="text-xs font-bold text-[#1C1C1E]">循环组数</span>
                      <span className="text-sm font-extrabold text-[#FF9500] font-mono tabular-nums">
                        {totalSets} 组
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() => handleCustomDurationChange("sets", false)}
                        className="h-10 w-10 rounded-full bg-white border border-[#E5E5EA] flex items-center justify-center text-[#1C1C1E] active:scale-95 transition-transform shadow-sm shrink-0"
                        aria-label="减少组数"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <input
                        type="range"
                        min="1"
                        max="50"
                        step="1"
                        value={totalSets}
                        onChange={(e) => {
                          setSelectedPreset("自定义");
                          setSelectedPlanId(null);
                          setTotalSets(parseInt(e.target.value, 10));
                        }}
                        className="flex-1 accent-[#FF9500] h-1.5 rounded-lg appearance-none bg-[#E5E5EA] cursor-pointer"
                        id="sets-slider"
                      />
                      <button
                        onClick={() => handleCustomDurationChange("sets", true)}
                        className="h-10 w-10 rounded-full bg-white border border-[#E5E5EA] flex items-center justify-center text-[#1C1C1E] active:scale-95 transition-transform shadow-sm shrink-0"
                        aria-label="增加组数"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Save as Local Custom Plan */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      saveCustomPlan(newPlanName);
                    }}
                    className="bg-white rounded-2xl p-4 border border-[#E5E5EA] space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#1C1C1E]">保存为常用方案</span>
                      {planSavedNotice && (
                        <span className="text-xs font-semibold text-[#34C759] flex items-center gap-1">
                          <Check className="h-3.5 w-3.5" />
                          已保存到本地
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={newPlanName}
                        onChange={(e) => setNewPlanName(e.target.value)}
                        placeholder={`输入名称（默认：自定义 ${workDuration}s/${restDuration}s）`}
                        maxLength={24}
                        className="flex-1 min-w-0 h-10 bg-[#F2F2F7] text-xs text-[#1C1C1E] px-3.5 rounded-xl border border-transparent focus:bg-white focus:border-[#007AFF] focus:outline-none transition-colors"
                        id="save-plan-name-input"
                      />
                      <button
                        type="submit"
                        className="h-10 px-4 rounded-xl bg-[#1C1C1E] hover:bg-[#2C2C2E] text-white text-xs font-bold shrink-0 transition-colors whitespace-nowrap"
                        id="save-plan-submit-btn"
                      >
                        保存方案
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* TAB 3: HISTORY */}
              {activeTab === "history" && (
                <div className="space-y-3" id="apple-history-container">
                  {historyLogs.length === 0 ? (
                    <div className="text-center py-10 bg-[#F2F2F7]/40 border border-[#E5E5EA]/50 rounded-2xl">
                      <Award className="h-7 w-7 text-[#AEAEB2] mx-auto mb-2 opacity-60" />
                      <p className="text-xs text-[#8E8E93] font-medium">暂无训练记录</p>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between px-1">
                        <span className="text-xs font-bold text-[#8E8E93]">最近记录</span>
                        <button
                          onClick={clearAllLogs}
                          className="text-xs text-[#FF3B30] hover:underline flex items-center gap-1 font-semibold"
                          id="apple-clear-logs"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>清空</span>
                        </button>
                      </div>
                      <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                        {historyLogs.map((log) => (
                          <div
                            key={log.id}
                            className="bg-[#F2F2F7]/50 border border-[#E5E5EA]/50 rounded-xl p-3 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="font-bold text-xs text-[#1C1C1E] truncate">{log.presetName}</div>
                              <div className="flex items-center gap-2 text-xs text-[#636366] mt-1 font-mono tabular-nums">
                                <span>{log.setsCompleted}组</span>
                                <span aria-hidden="true">·</span>
                                <span className="flex items-center gap-1">
                                  <Clock className="h-3 w-3" />
                                  {formatMinutesAndSeconds(log.totalDuration)}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>{log.date}</span>
                              </div>
                            </div>

                            <button
                              onClick={(e) => deleteLog(log.id, e)}
                              className="h-9 w-9 rounded-full hover:bg-[#FF3B30]/10 hover:text-[#FF3B30] text-[#AEAEB2] flex items-center justify-center transition-colors shrink-0"
                              title="删除"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* Voice Reference (Compact) */}
              <div className="border-t border-[#F2F2F7] pt-5">
                <div className="bg-[#1C1C1E] text-white rounded-2xl p-4">
                  <div className="flex items-center gap-2 mb-3">
                    <CheckCircle2 className="h-4 w-4 text-[#30B0C7] shrink-0" />
                    <h4 className="font-bold text-xs text-[#F2F2F7]">语音口令</h4>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="bg-white/8 px-3 py-2 rounded-xl flex justify-between items-center">
                      <span className="text-[#FF9500] font-semibold">准备</span>
                      <span className="text-[#AEAEB2]">“准备好了”</span>
                    </div>
                    <div className="bg-white/8 px-3 py-2 rounded-xl flex justify-between items-center">
                      <span className="text-[#34C759] font-semibold">开始</span>
                      <span className="text-[#AEAEB2]">“开始 / 走起”</span>
                    </div>
                    <div className="bg-white/8 px-3 py-2 rounded-xl flex justify-between items-center">
                      <span className="text-[#FF3B30] font-semibold">暂停</span>
                      <span className="text-[#AEAEB2]">“暂停”</span>
                    </div>
                    <div className="bg-white/8 px-3 py-2 rounded-xl flex justify-between items-center">
                      <span className="text-[#007AFF] font-semibold">跳过</span>
                      <span className="text-[#AEAEB2]">“下一组”</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Sheet Footer */}
            <div className="px-6 py-4 bg-[#F2F2F7] border-t border-[#E5E5EA] flex justify-end shrink-0">
              <button
                onClick={() => setIsSettingsOpen(false)}
                className="w-full sm:w-28 h-11 rounded-xl bg-[#007AFF] hover:bg-[#0072E3] text-white text-xs font-bold transition-colors"
              >
                完成
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4. COMPACT FOOTER */}
      <footer className="w-full text-center py-4 border-t border-[#E5E5EA]/60 text-[#8E8E93] text-[11px] font-medium bg-[#F2F2F7]">
        Halo!
      </footer>
    </div>
  );
}
