"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { gsap } from "gsap";
import { ArrowRight, Check, Clock3, ExternalLink, RotateCcw } from "lucide-react";
import questions from "@/lib/questions.json";
import WelcomeAnimation from "./welcome-animation";
import QrCode from "@/components/qr-code";
import {
  dealQuestionRound,
  initialState,
  loadQuestionDeck,
  QUESTION_BANK_VERSION,
  QUESTION_SECONDS,
  QuestionDeck,
  remainingSeconds,
  saveQuestionDeck,
  scoreAnswers,
  transition,
} from "@/lib/quiz";
import {
  buildSharePath,
  buildShareUrl,
  createSessionRecord,
  flushSyncQueue,
  requestPersistentStorage,
  saveSessionRecord,
  type SessionRecord,
} from "@/lib/sessions";

export default function Home() {
  const [state, dispatch] = useReducer(
    (s: typeof initialState, a: Parameters<typeof transition>[1]) => transition(s, a),
    initialState,
  );
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [seconds, setSeconds] = useState(QUESTION_SECONDS);
  const [isStarting, setIsStarting] = useState(false);
  const [sessionRecord, setSessionRecord] = useState<SessionRecord | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const startButtonRef = useRef<HTMLButtonElement>(null);
  const launchArrowRef = useRef<SVGSVGElement>(null);
  const launchTweenRef = useRef<gsap.core.Tween | null>(null);
  const questionDeckRef = useRef<QuestionDeck | null>(null);
  const savedFinishedAtRef = useRef<number>(0);
  const question = state.questions[state.index];
  const score = scoreAnswers(state.answers, state.questions);

  useEffect(() => {
    void requestPersistentStorage();
    void flushSyncQueue();

    const retrySync = () => {
      void flushSyncQueue();
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") void flushSyncQueue();
    };

    window.addEventListener("online", retrySync);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("online", retrySync);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
    if (state.stage === "welcome") nameRef.current?.focus();
    else headingRef.current?.focus();
  }, [state.stage, state.index]);

  useEffect(() => {
    if (state.stage !== "welcome") return;
    launchTweenRef.current?.kill();
    launchTweenRef.current = null;
    if (launchArrowRef.current) gsap.set(launchArrowRef.current, { clearProps: "transform,opacity,visibility" });
  }, [state.stage]);

  useEffect(() => () => {
    launchTweenRef.current?.kill();
  }, []);

  useEffect(() => {
    if (state.stage !== "question" || !question) return;
    const tick = () => {
      const now = Date.now();
      setSeconds(remainingSeconds(state.deadline, now));
      if (now >= state.deadline) dispatch({ type: "submit", questionId: question.id, now });
    };
    tick();
    const interval = window.setInterval(tick, 200);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("focus", tick);
    };
  }, [state.stage, state.deadline, question]);

  useEffect(() => {
    if (state.stage !== "results" || !state.finishedAt) return;
    if (savedFinishedAtRef.current === state.finishedAt) return;
    savedFinishedAtRef.current = state.finishedAt;

    const record = createSessionRecord({
      finishedAt: state.finishedAt,
      version: QUESTION_BANK_VERSION,
      dealtQuestions: state.questions,
      answers: state.answers,
      durationsMs: state.durationsMs,
      questionBank: questions,
      name: state.name,
    });
    saveSessionRecord(record);
    setSessionRecord(record);
    void requestPersistentStorage();
    void flushSyncQueue();
  }, [state.stage, state.finishedAt, state.questions, state.answers, state.durationsMs, state.name]);

  const sharePath = sessionRecord ? buildSharePath(sessionRecord) : "";
  const shareUrl = sessionRecord
    ? typeof window !== "undefined"
      ? buildShareUrl(sessionRecord, window.location.origin)
      : sharePath
    : "";

  function restart() {
    setName("");
    setError("");
    setSeconds(QUESTION_SECONDS);
    setIsStarting(false);
    setSessionRecord(null);
    savedFinishedAtRef.current = 0;
    dispatch({ type: "reset" });
  }

  function startChallenge() {
    if (!name.trim() || isStarting) {
      if (!name.trim()) {
        setError("Please enter your name to begin.");
        nameRef.current?.focus();
      }
      return;
    }

    setError("");
    const beginAttempt = () => {
      launchTweenRef.current = null;
      setIsStarting(false);
      setSessionRecord(null);
      savedFinishedAtRef.current = 0;
      const deck = questionDeckRef.current ?? loadQuestionDeck(questions);
      questionDeckRef.current = deck;
      const round = dealQuestionRound(questions, deck);
      saveQuestionDeck(questions, deck);
      dispatch({ type: "start", name, now: Date.now(), questions: round });
    };

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !launchArrowRef.current) {
      beginAttempt();
      return;
    }

    setIsStarting(true);
    const buttonWidth = startButtonRef.current?.getBoundingClientRect().width ?? 0;
    launchTweenRef.current = gsap.to(launchArrowRef.current, {
      x: buttonWidth,
      autoAlpha: 0,
      duration: 0.5,
      ease: "power2.in",
      overwrite: true,
      onComplete: beginAttempt,
    });
  }

  return (
    <div className="site-shell">
      {state.stage === "welcome" && <WelcomeAnimation />}
      <header className="site-header">
        <Image className="wordmark" src="/identiko.svg" alt="Identiko" width={473} height={150} priority />
      </header>
      <main>
        {state.stage === "welcome" && (
          <section className="welcome">
            <p className="game-name">Identiko Intigrated Solutions</p>
            <h1 className="playful-heading">Ready to play?</h1>
            <p className="welcome-intro">Five everchanging situations. A few sneaky details.<br />What would you choose?</p>
            <p className="game-rules">5 questions per round · 30 seconds each</p>
            <form className="name-form" onSubmit={e => { e.preventDefault(); startChallenge(); }}>
              <label className="sr-only" htmlFor="name">Your name</label>
              <input id="name" className="!border-0" ref={nameRef} value={name} onChange={e => { setName(e.target.value); setError(""); }} placeholder="What should we call you?" autoComplete="off" maxLength={80} required aria-invalid={!!error} aria-describedby={error ? "name-error" : "privacy-note"} />
              {error && <p id="name-error" role="alert" className="error">{error}</p>}
              <button ref={startButtonRef} className="primary overflow-hidden" type="submit" disabled={isStarting} aria-busy={isStarting}>
                Let’s play <ArrowRight ref={launchArrowRef} data-launch-arrow size={22} />
              </button>
            </form>
            <p className="instructions">When time runs out, your selected answer is locked in automatically. No selection counts as unanswered.</p>
            <p id="privacy-note" className="small-note">Saved with your score with QR link.</p>
          </section>
        )}
        {state.stage === "question" && (
          <section className="quiz-panel" aria-label="Quiz">
            <div className="quiz-top">
              <span className="progress-label" aria-label={`Question ${state.index + 1} of ${state.questions.length}`}>{state.index + 1} of {state.questions.length}</span>
              <span className={`timer ${seconds <= 10 ? "urgent" : ""}`} role="timer" aria-label={`${Math.floor(seconds / 60)} minutes ${seconds % 60} seconds remaining`}><Clock3 size={20} />{String(Math.floor(seconds / 60)).padStart(2, "0")}:{String(seconds % 60).padStart(2, "0")}</span>
            </div>
            <h1 ref={headingRef} tabIndex={-1} className="scenario">{question.prompt}</h1>
            <form onSubmit={e => { e.preventDefault(); dispatch({ type: "submit", questionId: question.id, now: Date.now() }); }}>
              <fieldset>
                <legend className="sr-only">Choose the best answer</legend>
                <div className="options">{question.options.map((option, optionIndex) => (
                  <label key={`${question.id}-${option.id}`} className={`option ${state.selected === option.id ? "selected" : ""}`}>
                    <input type="radio" name={question.id} value={option.id} checked={state.selected === option.id} onChange={() => dispatch({ type: "select", questionId: question.id, optionId: option.id, now: Date.now() })} />
                    <span className="option-letter">{String.fromCharCode(65 + optionIndex)}</span><span className="option-text">{option.text}</span>
                    {state.selected === option.id && <Check size={24} className="option-check" aria-hidden="true" />}
                  </label>
                ))}</div>
              </fieldset>
              <div className="question-bottom"><p className="small-note">We’ll reveal the answers at the end.</p><button className="primary" disabled={!state.selected} type="submit">{state.index === state.questions.length - 1 ? "See my results" : "Next"}<ArrowRight size={22} /></button></div>
            </form>
          </section>
        )}
        {state.stage === "results" && (
          <section className="results-panel">
            <div className="result-hero">
              <div className="result-copy">
                <h1 ref={headingRef} tabIndex={-1} className="playful-heading">Nice playing, <span>{state.name}!</span></h1>
                <p className="result-tagline">Little details make a big difference.</p>
                <p className="small-note">Your score for these {state.questions.length} questions — there’s always more to discover.</p>
              </div>
              <div className="score-block"><strong>{score}<span> / {state.questions.length}</span></strong><p>{Math.round((score / state.questions.length) * 100)}% accuracy</p></div>
            </div>
            {sessionRecord && (
              <aside className="result-share" aria-label="Take your results with you">
                <QrCode
                  value={shareUrl}
                  label={`QR code for booth session ${sessionRecord.id}`}
                  className="result-qr"
                />
                <div className="result-share-copy">
                  <p className="share-title">Scan for your results</p>
                  <p className="share-code">Code: <strong>{sessionRecord.id}</strong></p>
                  <Link href={sharePath} className="share-link">
                    Open phone summary <ExternalLink size={14} className="inline-icon" />
                  </Link>
                </div>
              </aside>
            )}
            <h2 className="review-heading">Let’s take another look</h2>
            <div className="review-list">{state.questions.map((q, index) => {
              const answer = state.answers[index];
              const correct = answer.optionId === q.correctOptionId;
              return <article className="review-row" key={q.id}>
                <div className="review-top"><span>Question {index + 1}</span><span className={`answer-status ${correct ? "correct" : "incorrect"}`}>{correct ? "Correct" : answer.optionId ? "Incorrect" : "Unanswered"}{answer.timedOut ? " · Time expired" : ""}</span></div>
                <h3>{q.category}</h3>
                <p><strong>Your answer: </strong>{answer.optionId ? q.options.find(o => o.id === answer.optionId)?.text : "No answer selected."}</p>
                <p><strong>Correct answer: </strong>{q.options.find(o => o.id === q.correctOptionId)?.text}</p>
                <p className="explanation">{q.explanation}</p>
              </article>;
            })}</div>
            <div className="restart-area"><button className="primary" onClick={restart}><RotateCcw size={22} /> Play again</button><p className="small-note">A fresh round for you or the next player.</p></div>
          </section>
        )}
      </main>
    </div>
  );
}
