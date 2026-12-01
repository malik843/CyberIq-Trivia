"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Clock3, Lightbulb, ShieldCheck, XCircle } from "lucide-react";
import questions from "@/lib/questions.json";
import {
  decodeSessionFragment,
  reconstructSessionReview,
  type SessionRecord,
} from "@/lib/sessions";

function formatDuration(ms: number): string {
  const seconds = ms / 1000;
  return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)}s`;
}

export default function SharedResultPage() {
  const [status, setStatus] = useState<"loading" | "ready" | "invalid">("loading");
  const [record, setRecord] = useState<SessionRecord | null>(null);

  useEffect(() => {
    const readHash = () => {
      const decoded = decodeSessionFragment(window.location.hash);
      if (decoded) {
        setRecord(decoded);
        setStatus("ready");
      } else {
        setRecord(null);
        setStatus("invalid");
      }
    };
    readHash();
    window.addEventListener("hashchange", readHash);
    return () => window.removeEventListener("hashchange", readHash);
  }, []);

  const reviewItems = record ? reconstructSessionReview(record, questions) : [];
  const missedItems = reviewItems.filter(item => !item.correct);
  const totalMs = record ? record.ms.reduce((sum, value) => sum + value, 0) : 0;
  const accuracy = record && record.q.length > 0 ? Math.round((record.s / record.q.length) * 100) : 0;

  return (
    <div className="site-shell">
      <header className="site-header site-header-row">
        <Link href="/" aria-label="Identiko home">
          <Image className="wordmark" src="/identiko.svg" alt="Identiko" width={473} height={150} priority />
        </Link>
        {record && (
          <span className="booth-pill" aria-label={`Booth code ${record.id}`}>
            Code: <strong>{record.id}</strong>
          </span>
        )}
      </header>

      <main className="subpage-main">
        {status === "loading" && (
          <section className="share-fallback" aria-live="polite">
            <h1 className="playful-heading">Loading your results…</h1>
            <p className="small-note">Reading directly from your link — nothing is sent to a server.</p>
          </section>
        )}

        {status === "invalid" && (
          <section className="share-fallback">
            <h1 className="playful-heading">Result link not found</h1>
            <p className="welcome-intro">This link is missing or incomplete. Scan the QR code at the booth again, or try a fresh round.</p>
            <Link className="primary" href="/">
              Play the challenge <ArrowRight size={20} />
            </Link>
          </section>
        )}

        {status === "ready" && record && (
          <section className="share-panel">
            <div className="share-hero">
              <div className="share-hero-copy">
                <p className="game-name">Identiko Cyber IQ Snapshot</p>
                <h1 className="playful-heading">
                  {record.n ? (
                    <>Nice playing, <span>{record.n}!</span></>
                  ) : (
                    "Your Cyber IQ Results"
                  )}
                </h1>
                <p className="share-meta">
                  <span>Booth code: <strong>{record.id}</strong></span>
                  <span aria-hidden="true">·</span>
                  <span><Clock3 size={15} className="inline-icon" /> {formatDuration(totalMs)} total</span>
                  <span aria-hidden="true">·</span>
                  <span>{new Date(record.t).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</span>
                </p>
                <p className="small-note">
                  Rendered directly from your link alone. Fragments stay in your browser and are never sent to a server.
                </p>
              </div>
              <div className="score-block share-score">
                <strong>
                  {record.s}
                  <span> / {record.q.length}</span>
                </strong>
                <p>{accuracy}% accuracy</p>
              </div>
            </div>

            <section className="tips-section" aria-labelledby="tips-heading">
              <h2 id="tips-heading" className="review-heading">
                <Lightbulb size={22} className="inline-icon" />{" "}
                {missedItems.length > 0 ? "Your learning tips" : "Clean sweep!"}
              </h2>
              {missedItems.length > 0 ? (
                <div className="tips-grid">
                  {missedItems.map(item => (
                    <article className="tip-card" key={`tip-${item.questionId}`}>
                      <div className="tip-card-top">
                        <span>Question {item.questionNumber}</span>
                        <span>{item.category}</span>
                      </div>
                      <p>{item.learningTip}</p>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="tip-card tip-card-perfect">
                  <p>
                    <ShieldCheck size={20} className="inline-icon" /> You answered every scenario correctly. Keep questioning urgent links, unexpected requests, and unverified devices.
                  </p>
                </div>
              )}
            </section>

            <section className="share-review" aria-labelledby="share-review-heading">
              <h2 id="share-review-heading" className="review-heading">Question-by-question review</h2>
              <div className="share-review-list">
                {reviewItems.map(item => (
                  <article className="review-row share-review-row" key={item.questionId}>
                    <div className="review-top">
                      <span>Question {item.questionNumber} · {formatDuration(item.durationMs)}</span>
                      <span className={`answer-status ${item.correct ? "correct" : "incorrect"}`}>
                        {item.correct ? (
                          <><CheckCircle2 size={15} className="inline-icon" /> Correct</>
                        ) : (
                          <><XCircle size={15} className="inline-icon" /> {item.unanswered ? "Unanswered" : "Incorrect"}</>
                        )}
                      </span>
                    </div>
                    <h3>{item.category}</h3>
                    <p className="share-prompt">{item.prompt}</p>
                    <p><strong>Your answer: </strong>{item.selectedOptionText ?? "No answer selected."}</p>
                    {!item.correct && (
                      <p><strong>Best answer: </strong>{item.correctOptionText}</p>
                    )}
                    <p className="explanation">{item.learningTip}</p>
                  </article>
                ))}
              </div>
            </section>

            <div className="share-footer">
              <Link className="primary" href="/">
                Take a fresh challenge <ArrowRight size={20} />
              </Link>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
