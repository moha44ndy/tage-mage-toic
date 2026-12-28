/**
 * Moteur d’examen jour J — TAGE MAGE (et session ECRICOME = même format FNEGE).
 * Ordre imposé, 20 min / sous-test, pas de retour, pas d’avance.
 */
const TAGE_CM = [
  "A — (1) seule suffit ; (2) seule ne suffit pas",
  "B — (2) seule suffit ; (1) seule ne suffit pas",
  "C — il faut (1) et (2) ensemble ; aucune seule ne suffit",
  "D — (1) seule suffit et (2) seule suffit",
  "E — même (1) et (2) ensemble ne suffisent pas",
];

const ExamEngine = (() => {
  const LETTER = (n) => (n == null || Number.isNaN(n) ? "—" : String.fromCharCode(65 + n));

  function scoreTage(sections, frozen) {
    const per = sections.map((sec, s) => {
      let ok = 0;
      sec.questions.forEach((q, i) => {
        if (frozen[s][i] === q.answer) ok += 1;
      });
      return { id: sec.id, name: sec.name, ok, total: sec.questions.length, points: ok * 4 };
    });
    const raw = per.reduce((a, p) => a + p.points, 0);
    const scaled = Math.round((raw * 5) / 3);
    const parts = [
      { name: "Résolution de problèmes (Calcul + CM)", points: Math.round((per[1].points + per[3].points) / 2) },
      { name: "Aptitudes verbales (Compréhension + Expression)", points: Math.round((per[0].points + per[4].points) / 2) },
      { name: "Raisonnement logique (Raisonnement + Logique)", points: Math.round((per[2].points + per[5].points) / 2) },
    ];
    return { per, raw, scaled, parts, correct: per.reduce((a, p) => a + p.ok, 0) };
  }

  function initExam(cfg) {
    if (!cfg.sections?.length) return;

    const sections = cfg.sections;
    const storeKey = `exam-draft-${cfg.examId}`;
    let started = false;
    let finished = false;
    let secIdx = 0;
    let phase = "cover";
    let answers = sections.map((s) => s.questions.map(() => null));
    let sectionTimers = [];
    let examElapsed = 0;
    let examTick = null;
    let waitTimer = null;
    let sectionTimer = null;
    let qFocus = 0;

    const cover = document.getElementById("exam-cover");
    const shell = document.getElementById("exam-shell");
    const stage = document.getElementById("exam-stage");
    const timerEl = document.getElementById("exam-timer");
    const globalEl = document.getElementById("exam-global");
    const titleEl = document.getElementById("exam-live-title");
    const subEl = document.getElementById("exam-live-sub");
    const grilleEl = document.getElementById("exam-grille");
    const brouillon = document.getElementById("exam-brouillon");
    const startBtn = document.getElementById("exam-start");
    const agree = document.getElementById("exam-agree");

    try {
      const saved = JSON.parse(localStorage.getItem(storeKey) || "null");
      if (saved?.brouillon && brouillon) brouillon.value = saved.brouillon;
    } catch { /* ignore */ }

    brouillon?.addEventListener("input", () => {
      localStorage.setItem(storeKey, JSON.stringify({ brouillon: brouillon.value }));
    });

    function setCoverVisible(v) {
      if (cover) cover.style.display = v ? "" : "none";
      if (shell) shell.classList.toggle("active", !v);
      document.body.classList.toggle("exam-running", !v);
    }

    function paintGlobal() {
      if (globalEl) globalEl.textContent = AST.formatTime(Math.min(examElapsed, 120 * 60));
    }

    function startGlobal() {
      if (examTick) return;
      examTick = setInterval(() => {
        examElapsed += 1;
        paintGlobal();
      }, 1000);
    }

    function collectSectionAnswers() {
      const sec = sections[secIdx];
      sec.questions.forEach((_, i) => {
        const sel = stage.querySelector(`input[name="s${secIdx}q${i}"]:checked`);
        answers[secIdx][i] = sel ? Number(sel.value) : answers[secIdx][i];
      });
    }

    function renderGrille() {
      if (!grilleEl) return;
      const sec = sections[secIdx];
      grilleEl.innerHTML = sec.questions
        .map((_, i) => {
          const answered = answers[secIdx][i] != null ? " answered" : "";
          const current = i === qFocus ? " current" : "";
          return `<button type="button" class="${answered}${current}" data-jump="${i}">${i + 1}</button>`;
        })
        .join("");
      grilleEl.querySelectorAll("button").forEach((btn) => {
        btn.addEventListener("click", () => {
          qFocus = Number(btn.dataset.jump);
          document.getElementById(`eq-${secIdx}-${qFocus}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
          renderGrille();
        });
      });
    }

    function renderBrief() {
      const sec = sections[secIdx];
      phase = "brief";
      if (titleEl) titleEl.textContent = cfg.title;
      if (subEl) subEl.textContent = `Consigne · ${sec.name} · 20 min dès le départ`;
      stage.innerHTML = `<div class="panel exam-brief">
        <h2>${sec.name}</h2>
        <p class="lede">${sec.instructions}</p>
        <p><strong>15 questions · 20 minutes.</strong> Une seule réponse A–E. Tu ne pourras plus revenir à ce sous-test ensuite.</p>
        <button class="btn btn-primary" type="button" id="exam-begin-sec">Ouvrir le sujet et lancer les 20 min</button>
      </div>`;
      if (timerEl) timerEl.textContent = "20:00";
      document.getElementById("exam-begin-sec")?.addEventListener("click", startSection);
      if (grilleEl) grilleEl.innerHTML = "";
    }

    function questionHtml(q, i) {
      const choices = (q.cm ? TAGE_CM : q.choices)
        .map(
          (c, j) => `<label class="choice" data-q="${i}" data-c="${j}">
            <input type="radio" name="s${secIdx}q${i}" value="${j}" ${answers[secIdx][i] === j ? "checked" : ""} />
            <span><strong>${LETTER(j)}.</strong> ${c}</span>
          </label>`
        )
        .join("");
      return `<article class="question" id="eq-${secIdx}-${i}" data-index="${i}">
        <div class="q-num">Question ${i + 1}</div>
        <div class="prompt">${q.prompt}</div>
        <div class="choices">${choices}</div>
      </article>`;
    }

    function renderSection() {
      const sec = sections[secIdx];
      let lastKey = null;
      const html = sec.questions
        .map((q, i) => {
          let block = "";
          const key = q.passageKey || q.passageTitle || null;
          if (q.passage && key !== lastKey) {
            lastKey = key;
            block = `<div class="passage"><div class="passage-title">${q.passageTitle || "Texte"}</div><div class="passage-body">${q.passage}</div></div>`;
          }
          return block + questionHtml(q, i);
        })
        .join("");
      stage.innerHTML = `<div class="exam-paper">${html}
        <div class="panel" style="margin-top:1rem">
          <p style="margin:0 0 .7rem">Quand tu as fini ce sous-test : tu poses le crayon et tu attends la fin des 20 minutes, comme en salle.</p>
          <button class="btn" type="button" id="exam-early">J’ai terminé ce sous-test (attendre la fin du temps)</button>
        </div>
      </div>`;
      stage.querySelectorAll('input[type="radio"]').forEach((input) => {
        input.addEventListener("change", () => {
          collectSectionAnswers();
          const q = Number(input.name.split("q")[1]);
          qFocus = q;
          stage.querySelectorAll(`.choice[data-q="${q}"]`).forEach((el) => el.classList.remove("selected"));
          input.closest(".choice")?.classList.add("selected");
          renderGrille();
        });
      });
      stage.querySelectorAll(".choice").forEach((lab) => {
        const inp = lab.querySelector("input");
        if (inp?.checked) lab.classList.add("selected");
      });
      document.getElementById("exam-early")?.addEventListener("click", () => {
        collectSectionAnswers();
        enterWait(false);
      });
      renderGrille();
    }

    function startSection() {
      phase = "run";
      const sec = sections[secIdx];
      if (titleEl) titleEl.textContent = cfg.title;
      if (subEl) subEl.textContent = `${sec.name} · sous-test ${secIdx + 1}/6`;
      renderSection();
      sectionTimer = AST.createTimer({
        totalSec: sec.durationSec || 20 * 60,
        el: timerEl,
        onEnd: () => {
          if (phase === "run" || phase === "wait") closeSection(true);
        },
      });
      sectionTimer.start();
    }

    function enterWait(auto) {
      if (phase !== "run") return;
      collectSectionAnswers();
      phase = "wait";
      stage.querySelectorAll('input[type="radio"]').forEach((el) => {
        el.disabled = true;
      });
      const remain = sectionTimer?.getRemaining?.() ?? 0;
      stage.innerHTML = `<div class="panel exam-wait">
        <h2>Sous-test clos</h2>
        <p>${auto ? "Temps écoulé." : "Tu as rendu ce sous-test."} Comme le jour J : <strong>tu ne passes pas au suivant</strong> avant la fin des 20 minutes, et tu ne reviens pas en arrière.</p>
        <p>Temps restant avant le sous-test suivant : <strong id="wait-remain">${AST.formatTime(remain)}</strong></p>
      </div>`;
      if (waitTimer) clearInterval(waitTimer);
      waitTimer = setInterval(() => {
        const r = sectionTimer?.getRemaining?.() ?? 0;
        const el = document.getElementById("wait-remain");
        if (el) el.textContent = AST.formatTime(r);
      }, 250);
    }

    function closeSection() {
      if (phase === "run") collectSectionAnswers();
      if (waitTimer) {
        clearInterval(waitTimer);
        waitTimer = null;
      }
      sectionTimer?.stop();
      sectionTimers[secIdx] = 20 * 60 - (sectionTimer?.getRemaining?.() ?? 0);
      if (secIdx >= sections.length - 1) {
        finishExam(true);
        return;
      }
      secIdx += 1;
      qFocus = 0;
      renderBrief();
    }

    function finishExam() {
      if (finished) return;
      finished = true;
      phase = "done";
      if (examTick) clearInterval(examTick);
      document.body.classList.remove("exam-lock");
      window.onbeforeunload = null;

      const report = scoreTage(sections, answers);
      const mistakes = [];
      sections.forEach((sec, s) => {
        sec.questions.forEach((q, i) => {
          if (answers[s][i] !== q.answer) {
            mistakes.push({
              q: `${s + 1}.${i + 1}`,
              topic: `${sec.name} · ${q.topic || ""}`,
              chosen: answers[s][i],
              answer: q.answer,
              chosenLabel: answers[s][i] == null ? "sans réponse" : LETTER(answers[s][i]),
              answerLabel: LETTER(q.answer),
            });
          }
        });
      });

      AST.recordSession({
        track: cfg.track || "tage",
        module: cfg.module || "complet",
        score: report.correct,
        total: 90,
        durationSec: examElapsed,
        mistakes: mistakes.map((m) => ({ q: m.q, topic: m.topic, chosen: m.chosenLabel, answer: m.answerLabel })),
      });

      const rows = report.per
        .map(
          (p) => `<tr><td>${p.name}</td><td>${p.ok}/15</td><td>${p.points}/60</td></tr>`
        )
        .join("");
      const partRows = report.parts.map((p) => `<tr><td>${p.name}</td><td>${p.points}/60</td></tr>`).join("");

      let corr = "";
      sections.forEach((sec, s) => {
        corr += `<h3 style="margin-top:1.2rem">${sec.name}</h3>`;
        let lastKey = null;
        sec.questions.forEach((q, i) => {
          const key = q.passageKey || q.passageTitle || null;
          if (q.passage && key !== lastKey) {
            lastKey = key;
            corr += `<div class="passage"><div class="passage-title">${q.passageTitle || "Texte"}</div><div class="passage-body">${q.passage}</div></div>`;
          }
          const chosen = answers[s][i];
          const ok = chosen === q.answer;
          const choices = q.cm ? TAGE_CM : q.choices;
          corr += `<article class="question ${ok ? "is-ok is-ok-expanded" : "is-err"}" id="corr-${s}-${i}">
            <div class="q-num">S${s + 1} · Q${i + 1} · ${q.topic || ""} ${ok ? "· juste" : "· erreur"}</div>
            <div class="prompt">${q.prompt}</div>
            <p class="your-answer ${ok ? "your-answer-ok" : ""}">Ta réponse : ${chosen == null ? "aucune" : LETTER(chosen)}. Bonne réponse : ${LETTER(q.answer)} — ${choices[q.answer]}</p>
            <div class="correction show ${ok ? "" : "is-err"}"><strong>Correction</strong><div>${q.explanation}</div></div>
          </article>`;
        });
      });

      stage.innerHTML = `<div class="panel exam-result">
        <h1>Copie rendue</h1>
        <p class="lede">Score d’entraînement (barème 2025 : +4 / 0, sans points négatifs). Ce n’est <strong>pas</strong> un score officiel FNEGE.</p>
        <p style="font-family:var(--font-display);font-size:2rem;margin:.4rem 0"><strong>${report.scaled}</strong> / 600</p>
        <p>${report.correct}/90 justes · brut ${report.raw}/360 · durée ${AST.formatTime(examElapsed)}</p>
        <p>Objectif safe de préparation : <strong>440+</strong> (non obtenu tant que tu n’as pas le score officiel).</p>
        <table class="table"><thead><tr><th>Sous-test</th><th>Justes</th><th>Points</th></tr></thead><tbody>${rows}</tbody></table>
        <table class="table" style="margin-top:.8rem"><thead><tr><th>Partie</th><th>Score partie</th></tr></thead><tbody>${partRows}</tbody></table>
      </div>
      <div class="panel" style="margin-top:1rem"><h2>Correction détaillée</h2>${corr}</div>`;
      if (subEl) subEl.textContent = "Examen terminé · correction";
      if (timerEl) timerEl.textContent = "00:00";
      if (grilleEl) grilleEl.innerHTML = "";
      stage.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    const syncStart = () => {
      if (startBtn) startBtn.disabled = !agree?.checked;
    };
    agree?.addEventListener("change", syncStart);
    agree?.addEventListener("input", syncStart);
    agree?.addEventListener("click", () => setTimeout(syncStart, 0));

    startBtn?.addEventListener("click", () => {
      if (!agree?.checked) {
        agree?.focus();
        return;
      }
      started = true;
      setCoverVisible(false);
      startGlobal();
      window.onbeforeunload = (e) => {
        if (!finished) {
          e.preventDefault();
          e.returnValue = "";
        }
      };
      renderBrief();
    });

    syncStart();
  }

  return { initExam, scoreTage, TAGE_CM };
})();
