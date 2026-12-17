/**
 * AST Prep 2027 — suivi local (localStorage)
 * Distingue objectifs / progression ; n'invente aucun score officiel.
 */
const AST = (() => {
  const KEY = "ast-prep-2027-v1";

  const defaultState = () => ({
    createdAt: new Date().toISOString(),
    sessions: [],
    lessons: {},
    subtests: {
      calcul: { attempts: 0, best: null, last: null, weakTopics: [] },
      comprehension: { attempts: 0, best: null, last: null, weakTopics: [] },
      raisonnement: { attempts: 0, best: null, last: null, weakTopics: [] },
      conditions: { attempts: 0, best: null, last: null, weakTopics: [] },
      expression: { attempts: 0, best: null, last: null, weakTopics: [] },
      logique: { attempts: 0, best: null, last: null, weakTopics: [] },
    },
    toeic: {
      part5: { attempts: 0, best: null, last: null },
    },
    targets: {
      tageMage: 440,
      toeic: 945,
      confirmed: false,
    },
  });

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return defaultState();
      return { ...defaultState(), ...JSON.parse(raw) };
    } catch {
      return defaultState();
    }
  }

  function save(state) {
    localStorage.setItem(KEY, JSON.stringify(state));
  }

  function recordSession({ track, module, score, total, durationSec, mistakes = [] }) {
    const state = load();
    const pct = total ? Math.round((score / total) * 100) : 0;
    const entry = {
      id: crypto.randomUUID(),
      at: new Date().toISOString(),
      track,
      module,
      score,
      total,
      pct,
      durationSec,
      mistakes,
    };
    state.sessions.unshift(entry);
    state.sessions = state.sessions.slice(0, 100);

    if (track === "tage" && state.subtests[module]) {
      const s = state.subtests[module];
      s.attempts += 1;
      s.last = pct;
      s.best = s.best == null ? pct : Math.max(s.best, pct);
      mistakes.forEach((m) => {
        if (m.topic && !s.weakTopics.includes(m.topic)) s.weakTopics.push(m.topic);
      });
      s.weakTopics = s.weakTopics.slice(0, 8);
    }
    if (track === "toeic" && state.toeic[module]) {
      const s = state.toeic[module];
      s.attempts += 1;
      s.last = pct;
      s.best = s.best == null ? pct : Math.max(s.best, pct);
    }

    save(state);
    return entry;
  }

  function resetAll() {
    localStorage.removeItem(KEY);
    return defaultState();
  }

  function markLesson(id, title) {
    const state = load();
    if (!state.lessons) state.lessons = {};
    state.lessons[id] = {
      title: title || id,
      doneAt: new Date().toISOString(),
    };
    save(state);
    return state.lessons[id];
  }

  function buildProgressPayload() {
    const state = load();
    return {
      version: 1,
      updatedAt: new Date().toISOString(),
      lessons: state.lessons || {},
      sessions: state.sessions || [],
      subtests: state.subtests,
      toeic: state.toeic,
      targets: state.targets,
    };
  }

  function exportJSON() {
    return JSON.stringify(buildProgressPayload(), null, 2);
  }

  async function copyExport() {
    const text = exportJSON();
    try {
      await navigator.clipboard.writeText(text);
      return { ok: true, text };
    } catch {
      return { ok: false, text };
    }
  }

  function downloadProgressJSON() {
    const text = exportJSON();
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "progress.json";
    a.click();
    URL.revokeObjectURL(url);
    return text;
  }

  function formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function createTimer({ totalSec, el, onTick, onEnd }) {
    let remaining = totalSec;
    let running = false;
    let id = null;

    const paint = () => {
      if (!el) return;
      el.textContent = formatTime(remaining);
      el.classList.toggle("warn", remaining <= 120 && remaining > 60);
      el.classList.toggle("danger", remaining <= 60);
    };

    const tick = () => {
      remaining -= 1;
      paint();
      onTick?.(remaining);
      if (remaining <= 0) {
        stop();
        onEnd?.();
      }
    };

    const start = () => {
      if (running) return;
      running = true;
      paint();
      id = setInterval(tick, 1000);
    };

    const stop = () => {
      running = false;
      if (id) clearInterval(id);
      id = null;
    };

    const getElapsed = () => totalSec - remaining;
    const getRemaining = () => remaining;

    paint();
    return { start, stop, getElapsed, getRemaining };
  }

  function renderDashboard() {
    const state = load();
    const bars = document.querySelectorAll("[data-progress]");
    bars.forEach((el) => {
      const key = el.getAttribute("data-progress");
      const [track, module] = key.split(".");
      let pct = 0;
      if (track === "tage" && state.subtests[module]) pct = state.subtests[module].best ?? 0;
      if (track === "toeic" && state.toeic[module]) pct = state.toeic[module].best ?? 0;
      const fill = el.querySelector("span");
      if (fill) fill.style.width = `${pct}%`;
      const label = el.parentElement?.querySelector("[data-pct]");
      if (label) label.textContent = state.subtests?.[module]?.attempts || state.toeic?.[module]?.attempts
        ? `${pct}%`
        : "—";
    });

    const list = document.getElementById("session-history");
    if (list) {
      if (!state.sessions.length) {
        list.innerHTML = `<tr><td colspan="4">Aucune séance enregistrée pour l’instant.</td></tr>`;
      } else {
        list.innerHTML = state.sessions
          .slice(0, 8)
          .map(
            (s) => `<tr>
              <td>${new Date(s.at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</td>
              <td>${s.track.toUpperCase()} · ${s.module}</td>
              <td>${s.score}/${s.total} (${s.pct}%)</td>
              <td>${formatTime(s.durationSec || 0)}</td>
            </tr>`
          )
          .join("");
      }
    }

    const targetEl = document.getElementById("target-tage");
    if (targetEl) targetEl.textContent = `${state.targets.tageMage}+ / 600 (objectif safe, non obtenu)`;
    const toeicEl = document.getElementById("target-toeic");
    if (toeicEl) toeicEl.textContent = `≥ ${state.targets.toeic} (objectif safe / C1, non obtenu)`;

    const lessonList = document.getElementById("lesson-history");
    if (lessonList) {
      const lessons = Object.values(state.lessons || {});
      if (!lessons.length) {
        lessonList.innerHTML = `<tr><td colspan="2">Aucune leçon marquée « terminée ».</td></tr>`;
      } else {
        lessonList.innerHTML = lessons
          .map(
            (L) => `<tr>
              <td>${L.title}</td>
              <td>${new Date(L.doneAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</td>
            </tr>`
          )
          .join("");
      }
    }

    const bilan = document.getElementById("bilan-text");
    if (bilan) {
      const nS = state.sessions.length;
      const nL = Object.keys(state.lessons || {}).length;
      const calc = state.subtests.calcul;
      const cm = state.subtests.conditions;
      const p5 = state.toeic.part5;
      bilan.textContent =
        `Leçons marquées : ${nL} · Séances quiz : ${nS}\n` +
        `Calcul : ${calc.attempts} essai(s), best ${calc.best ?? "—"}% · CM : ${cm.attempts} essai(s), best ${cm.best ?? "—"}%\n` +
        `TOEIC Part5 : ${p5.attempts} essai(s), best ${p5.best ?? "—"}%\n` +
        (nS === 0 && nL === 0
          ? "→ Aucune donnée locale. Fais une séance (Corriger) ou marque une leçon, puis télécharge progress.json."
          : "→ Télécharge progress.json et remplace data/progress.json dans le projet (ou colle le JSON ici).");
    }

    const exportBtn = document.getElementById("btn-export-stats");
    const downloadBtn = document.getElementById("btn-download-json");
    const exportStatus = document.getElementById("export-status");
    const area = document.getElementById("export-area");

    const showText = (text, msg) => {
      if (exportStatus) exportStatus.textContent = msg;
      if (area) {
        area.style.display = "block";
        area.value = text;
        area.focus();
        area.select();
      }
    };

    if (exportBtn && !exportBtn.dataset.bound) {
      exportBtn.dataset.bound = "1";
      exportBtn.addEventListener("click", async () => {
        const { ok, text } = await copyExport();
        showText(
          text,
          ok ? "JSON copié — colle-le dans le chat." : "Copie impossible — sélectionne le JSON ci-dessous."
        );
      });
    }

    if (downloadBtn && !downloadBtn.dataset.bound) {
      downloadBtn.dataset.bound = "1";
      downloadBtn.addEventListener("click", () => {
        const text = downloadProgressJSON();
        showText(
          text,
          "Fichier progress.json téléchargé → déplace-le dans data/progress.json (remplace l’ancien)."
        );
      });
    }
  }

  function initLessonButton() {
    const btn = document.getElementById("mark-lesson");
    if (!btn) return;
    const id = btn.dataset.lessonId;
    const title = btn.dataset.lessonTitle || id;
    const state = load();
    if (state.lessons?.[id]) {
      btn.textContent = "Leçon déjà marquée ✓";
      btn.disabled = true;
    }
    btn.addEventListener("click", () => {
      markLesson(id, title);
      btn.textContent = "Leçon marquée ✓";
      btn.disabled = true;
    });
  }

  function initQuiz({ questions, track, module, timerSec, formId, timerId, scoreId }) {
    const form = document.getElementById(formId);
    const timerEl = document.getElementById(timerId);
    const scoreEl = document.getElementById(scoreId);
    if (!form || !questions?.length) return;

    let submitted = false;
    /** Snapshot figé au clic / fin du chrono — ne plus relire le DOM ensuite */
    let lockedAnswers = null;

    const timer = createTimer({
      totalSec: timerSec,
      el: timerEl,
      onEnd: () => {
        if (!submitted) submit(true);
      },
    });

    form.addEventListener("submit", (e) => e.preventDefault());

    let lastPassageKey = null;
    form.innerHTML = questions
      .map((q, i) => {
        const choices = q.choices
          .map(
            (c, j) => `<label class="choice" data-q="${i}" data-c="${j}">
              <input type="radio" name="q${i}" value="${j}" />
              <span><strong>${String.fromCharCode(65 + j)}.</strong> ${c}</span>
            </label>`
          )
          .join("");
        const passageKey = q.passageKey || q.passageTitle || null;
        let passageBlock = "";
        if (q.passage && passageKey !== lastPassageKey) {
          lastPassageKey = passageKey;
          const title = q.passageTitle || "Texte";
          passageBlock = `<div class="passage" id="passage-${i}">
            <div class="passage-title">${title}</div>
            <div class="passage-body">${q.passage}</div>
          </div>`;
        }
        return `${passageBlock}<article class="question" data-index="${i}" id="q-anchor-${i + 1}">
          <div class="q-num">Question ${i + 1}${q.topic ? ` · ${q.topic}` : ""}</div>
          <div class="prompt">${q.prompt}</div>
          <div class="choices">${choices}</div>
          <div class="correction" id="corr-${i}">
            <strong>Correction</strong>
            <div>${q.explanation}</div>
          </div>
        </article>`;
      })
      .join("");

    form.addEventListener("change", (e) => {
      if (submitted) return;
      const input = e.target;
      if (input.type !== "radio") return;
      const q = Number(input.name.replace("q", ""));
      form.querySelectorAll(`.choice[data-q="${q}"]`).forEach((el) => el.classList.remove("selected"));
      input.closest(".choice")?.classList.add("selected");
    });

    const startBtn = document.getElementById("start-session");
    const submitBtn = document.getElementById("submit-session");
    startBtn?.addEventListener("click", () => {
      timer.start();
      startBtn.disabled = true;
      if (submitBtn) submitBtn.disabled = false;
    });

    const letter = (n) => (n == null || Number.isNaN(n) ? "—" : String.fromCharCode(65 + n));

    function freezeAnswers() {
      return questions.map((q, i) => {
        const selected = form.querySelector(`input[name="q${i}"]:checked`);
        const chosen = selected ? Number(selected.value) : null;
        return {
          chosen: Number.isFinite(chosen) ? chosen : null,
          answer: q.answer,
          ok: Number.isFinite(chosen) && chosen === q.answer,
        };
      });
    }

    function submit(auto = false) {
      if (submitted) return;
      submitted = true;
      timer.stop();
      if (submitBtn) submitBtn.disabled = true;

      // 1) Figer immédiatement ce que tu as coché (avant tout changement d’affichage)
      lockedAnswers = freezeAnswers();

      // 2) Bloquer les radios pour qu’aucun clic / Enter ne change rien
      form.querySelectorAll('input[type="radio"]').forEach((input) => {
        input.disabled = true;
      });
      form.querySelectorAll(".choice").forEach((el) => el.classList.remove("selected"));

      let score = 0;
      const mistakes = [];

      questions.forEach((q, i) => {
        const { chosen, ok } = lockedAnswers[i];
        const article = form.querySelector(`article.question[data-index="${i}"]`);
        const numEl = article?.querySelector(".q-num");

        const yours = document.createElement("div");
        yours.className = "your-answer";
        if (ok) {
          score += 1;
          article?.classList.add("is-ok");
          yours.classList.add("your-answer-ok");
          yours.textContent = `Ta réponse (figée) : ${letter(chosen)} — correct.`;
          if (numEl) {
            numEl.innerHTML = `Question ${i + 1}${q.topic ? ` · ${q.topic}` : ""} <span class="badge-result badge-ok">juste · ${letter(chosen)}</span>`;
          }
        } else {
          mistakes.push({
            q: i + 1,
            topic: q.topic || "général",
            chosen,
            answer: q.answer,
            chosenLabel: chosen == null ? "sans réponse" : letter(chosen),
            answerLabel: letter(q.answer),
          });
          article?.classList.add("is-err");
          yours.textContent =
            chosen == null
              ? `Tu n’as pas répondu. Bonne réponse : ${letter(q.answer)}.`
              : `Ta réponse (figée) : ${letter(chosen)}. Bonne réponse : ${letter(q.answer)}.`;
          if (numEl) {
            numEl.innerHTML = `Question ${i + 1}${q.topic ? ` · ${q.topic}` : ""} <span class="badge-result badge-err">erreur</span>`;
          }
          const corr = document.getElementById(`corr-${i}`);
          corr?.classList.add("show", "is-err");
        }

        article?.querySelector(".choices")?.after(yours);

        form.querySelectorAll(`.choice[data-q="${i}"]`).forEach((el) => {
          const c = Number(el.getAttribute("data-c"));
          if (c === q.answer) el.classList.add("correct");
          if (chosen !== null && c === chosen && !ok) el.classList.add("wrong");
          if (chosen !== null && c === chosen && ok) el.classList.add("yours-ok");
        });
      });

      const durationSec = timer.getElapsed();
      AST.recordSession({ track, module, score, total: questions.length, durationSec, mistakes });

      if (scoreEl) {
        scoreEl.classList.add("show");
        const pct = Math.round((score / questions.length) * 100);
        const weak = [...new Set(mistakes.map((m) => m.topic))].join(", ") || "aucun";
        const errHtml = mistakes.length
          ? `<ul class="error-list">${mistakes
              .map(
                (m) =>
                  `<li><a href="#q-anchor-${m.q}">Q${m.q}</a> · ${m.topic} · tu as mis ${m.chosenLabel} → ${m.answerLabel}</li>`
              )
              .join("")}</ul>`
          : `<p>Aucune erreur.</p>`;
        scoreEl.innerHTML = `
          <h2>${auto ? "Temps écoulé — " : ""}Résultat : ${score}/${questions.length} (${pct}%)</h2>
          <p>Durée : ${AST.formatTime(durationSec)} · ${mistakes.length} erreur(s) · Thèmes : ${weak}</p>
          <p>Tes réponses ont été figées au moment de la validation — elles ne peuvent plus changer.</p>
          ${errHtml}
          <button class="btn toggle-all" type="button" id="show-all-corr">Déplier les questions justes</button>
        `;
        scoreEl.querySelector("#show-all-corr")?.addEventListener("click", (e) => {
          form.querySelectorAll(".question.is-ok").forEach((el) => {
            el.classList.add("is-ok-expanded");
            const idx = el.getAttribute("data-index");
            document.getElementById(`corr-${idx}`)?.classList.add("show");
          });
          e.currentTarget.remove();
        });
        scoreEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }

    submitBtn?.addEventListener("click", (e) => {
      e.preventDefault();
      submit(false);
    });
  }

  return {
    load,
    save,
    recordSession,
    resetAll,
    markLesson,
    exportJSON,
    copyExport,
    downloadProgressJSON,
    buildProgressPayload,
    formatTime,
    createTimer,
    renderDashboard,
    initQuiz,
    initLessonButton,
  };
})();

document.addEventListener("DOMContentLoaded", () => {
  if (document.body.dataset.page === "dashboard") AST.renderDashboard();
  AST.initLessonButton();
});
