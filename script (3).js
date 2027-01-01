/* ===== ВСТАВЬТЕ СЮДА КОНФИГ FIREBASE (из консоли проекта) ===== */
const firebaseConfig = {
  apiKey: "AIzaSyDKNcUV9Bu5kS6Nn4MZ-kDSYRt-Wmef5rI",
  authDomain: "quiz-53598.firebaseapp.com",
  databaseURL: "https://quiz-53598-default-rtdb.firebaseio.com",
  projectId: "quiz-53598",
  appId: "1:576808315087:web:ee8add318bca610fad6fba"
};
/* Правила Realtime Database:
{"rules":{"rooms":{"$room":{".read":true,".write":true}}}}
*/
const app = document.getElementById("app");
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const fail = e => app.innerHTML = `<div class="center"><h2>Нет связи с базой</h2><p>Проверьте конфиг и правила Firebase в script.js.</p><p>${esc(e.message || e)}</p></div>`;

const players = room => Object.entries(room.players || {}).sort((a, b) => a[1].t - b[1].t);
const ranking = room => players(room).map(([id, p]) => ({ id, name: p.name, n: room.scores?.[id] || 0 })).sort((a, b) => b.n - a.n);
const table = (room, now) => `<ol>${ranking(room).map(p => `<li class="${p.id === now ? "now" : ""}">${esc(p.name)}<b>${p.n}</b></li>`).join("")}</ol>`;

function options(s, active) {
  return `<div class="opts">${s.opts.map((o, i) => {
    let c = "";
    if (s.phase === "reveal") c = i === s.correct ? "right" : i === s.choice ? "wrong" : "dim";
    return `<button class="opt ${c}" data-i="${i}" ${active ? "" : "disabled"}>${"АБВГ"[i]}. ${esc(o)}</button>`;
  }).join("")}</div>`;
}

let db;
try {
  firebase.initializeApp(firebaseConfig);
  db = firebase.database();
  const code = new URLSearchParams(location.search).get("room");
  (code ? player(code.toUpperCase()) : host()).catch(fail);
} catch (e) { fail(e); }

/* ---------- ВЕДУЩИЙ (телевизор) ---------- */
async function host() {
  let save = JSON.parse(localStorage.getItem("quizHost") || "null");
  if (!save || !(await db.ref("rooms/" + save.code).get()).exists()) {
    const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let code, ok = false;
    while (!ok) {
      code = Array.from({ length: 5 }, () => abc[Math.random() * abc.length | 0]).join("");
      ok = (await db.ref("rooms/" + code).transaction(r => r ? undefined : { state: { phase: "lobby" } })).committed;
    }
    save = { code };
  }
  const ref = db.ref("rooms/" + save.code);
  const persist = () => localStorage.setItem("quizHost", JSON.stringify(save));
  persist();
  let room = {}, watched = null, timer = null;

  // одинаковое число вопросов и одинаковая сложность в каждом круге
  function makePlan(ids) {
    const n = ids.length;
    const pools = [1, 2, 3].map(d => shuffle(QUESTIONS.filter(q => q[1] === d)));
    const rounds = [];
    let added = true;
    while (added) {
      added = false;
      pools.forEach(p => { if (p.length >= n) { rounds.push(p.splice(0, n)); added = true; } });
    }
    return rounds.flat().map((q, i) => {
      const opts = shuffle(q.slice(3));
      return { pid: ids[i % n], cat: q[0], q: q[2], opts, correct: opts.indexOf(q[3]) };
    });
  }

  function ask(i) {
    const item = save.plan[i];
    if (!item) return ref.child("state").set({ phase: "end", total: save.plan.length });
    const { correct, ...pub } = item;
    return ref.child("state").set({ ...pub, i, total: save.plan.length, name: room.players[item.pid].name, phase: "q" });
  }

  function reveal(choice) {
    const s = room.state;
    if (s.phase !== "q") return;
    const item = save.plan[s.i];
    save.results[s.i] ??= choice;       // один ответ на вопрос
    persist();
    // счёт всегда пересчитывается из результатов, поэтому дважды не начислится
    const scores = {};
    save.results.forEach((c, i) => { const q = save.plan[i]; scores[q.pid] = (scores[q.pid] || 0) + (c === q.correct ? 1 : 0); });
    ref.update({ scores, state: { ...s, phase: "reveal", choice: save.results[s.i], correct: item.correct } });
  }

  function watch() {
    const s = room.state;
    const key = s.phase + (s.i ?? "");
    if (key === watched) return;
    watched = key;
    clearTimeout(timer);
    if (s.phase === "reveal") timer = setTimeout(() => ask(s.i + 1), 4500);
    if (s.phase === "q") ref.child("answers/" + s.i).on("value", snap => {
      const a = snap.val();
      if (a && a.pid === s.pid && room.state.i === s.i) { snap.ref.off(); reveal(a.c); }
    });
  }

  function draw() {
    const s = room.state, list = players(room);
    if (s.phase === "lobby") {
      app.innerHTML = `<div class="center"><h1>Своя очередь</h1><div id="qr"></div>
        <p>Наведите камеру телефона на код или откройте сайт и добавьте ?room=${save.code}</p>
        <p class="big code">${save.code}</p><h2>Игроков: ${list.length} из 10</h2>
        <p>${list.map(p => esc(p[1].name)).join(", ") || "Пока никого"}</p>
        <button class="btn" id="start" ${list.length < 3 ? "disabled" : ""}>Начать игру</button>
        <p>Нужно минимум 3 игрока</p></div>`;
      new QRCode($("#qr"), { text: location.href.split(/[?#]/)[0] + "?room=" + save.code, width: 512, height: 512 });
      $("#start").onclick = () => {
        save.plan = makePlan(list.map(p => p[0]));
        save.results = [];
        persist();
        ask(0);
      };
    } else if (s.phase === "end") {
      final(room, true);
      $("#again").onclick = () => {
        save = { code: save.code };
        persist();
        watched = null;
        ref.update({ answers: null, scores: null, state: { phase: "lobby" } });
      };
    } else {
      app.innerHTML = `<div class="grid"><section>
        <p>${esc(s.cat)}. Вопрос ${s.i + 1} из ${s.total}</p>
        <h1>Отвечает ${esc(s.name)}</h1><h2>${esc(s.q)}</h2>${options(s, false)}
        ${s.phase === "q" ? `<button class="btn ghost" id="skip">Пропустить ход (0 баллов)</button>` : `<h2>${s.choice === s.correct ? "Верно, +1 балл!" : "Мимо, 0 баллов"}</h2>`}
        </section><aside class="card"><h2>Таблица</h2>${table(room, s.pid)}</aside></div>`;
      if ($("#skip")) $("#skip").onclick = () => reveal(-1);
    }
  }

  ref.on("value", snap => {
    room = snap.val();
    if (!room?.state) return;
    // если ведущий перезагрузил страницу без сохранённой игры
    if (room.state.phase !== "lobby" && !save.plan) return ref.update({ answers: null, scores: null, state: { phase: "lobby" } });
    draw();
    watch();
  }, fail);
}

/* ---------- ИГРОК (телефон) ---------- */
async function player(code) {
  const ref = db.ref("rooms/" + code);
  if (!(await ref.child("state").get()).exists()) return app.innerHTML = `<div class="center"><h2>Комната ${esc(code)} не найдена</h2><p>Отсканируйте QR-код ещё раз.</p></div>`;
  let id = localStorage.getItem("quizPlayer");
  if (!id) { id = db.ref().push().key; localStorage.setItem("quizPlayer", id); }
  let last = "";

  ref.on("value", snap => {
    const room = snap.val(), s = room?.state;
    if (!s) return;
    const me = room.players?.[id];
    const view = JSON.stringify([s, me, room.scores, s.phase === "lobby" && players(room).length]);
    if (view === last) return;
    last = view;

    if (!me) {
      if (s.phase !== "lobby") return app.innerHTML = `<div class="center"><h2>Игра уже идёт</h2><p>Вы сможете войти перед следующей.</p></div>`;
      app.innerHTML = `<div class="center"><h2>Как вас зовут?</h2><input id="name" maxlength="20" placeholder="Имя"><button class="btn" id="join">Войти в игру</button><p id="msg"></p></div>`;
      $("#join").onclick = async () => {
        const name = $("#name").value.trim();
        if (!name) return $("#msg").textContent = "Введите имя";
        const res = await ref.child("players").transaction(p => {
          p = p || {};
          if (Object.keys(p).length >= 10) return;
          p[id] = { name, t: Date.now() };
          return p;
        });
        if (!res.committed) $("#msg").textContent = "Комната заполнена: 10 игроков";
      };
    } else if (s.phase === "lobby") {
      app.innerHTML = `<div class="center"><h2>${esc(me.name)}, вы в игре!</h2><p>Ждём, когда ведущий нажмёт «Начать игру».</p></div>`;
    } else if (s.phase === "end") {
      final(room, false);
    } else if (s.pid !== id) {
      app.innerHTML = `<div class="center"><h2>Сейчас отвечает ${esc(s.name)}</h2><p>Ваши баллы: ${room.scores?.[id] || 0}</p></div>`;
    } else {
      app.innerHTML = `<div class="center"><p>Ваш ход, ${esc(me.name)}</p><h2>${esc(s.q)}</h2>${options(s, s.phase === "q")}
        <h2 id="msg">${s.phase === "reveal" ? (s.choice === s.correct ? "Верно, +1 балл!" : "Неверно, 0 баллов") : ""}</h2></div>`;
      app.querySelectorAll(".opt").forEach(b => b.onclick = () => {
        app.querySelectorAll(".opt").forEach(x => { x.disabled = true; if (x !== b) x.classList.add("dim"); });
        // транзакция записывает только первый ответ
        ref.child("answers/" + s.i).transaction(a => a ? undefined : { pid: id, c: +b.dataset.i })
          .catch(() => { last = ""; $("#msg").textContent = "Не отправилось, проверьте связь и обновите страницу"; });
      });
    }
  }, fail);
}

/* ---------- ФИНАЛ ---------- */
function final(room, isHost) {
  const r = ranking(room), rounds = room.state.total / r.length;
  const winners = r.filter(p => p.n === r[0].n);
  app.innerHTML = `<div class="center"><h1>${winners.length > 1 ? "Ничья!" : "🏆 Победитель"}</h1>
    <h2>${winners.map(p => esc(p.name)).join(" и ")}</h2>
    <ol class="card">${r.map(p => `<li>${esc(p.name)}<b>${p.n} из ${rounds} (${Math.round(p.n / rounds * 100)}%)</b></li>`).join("")}</ol>
    ${isHost ? `<button class="btn" id="again">Новая игра</button>` : ""}</div>` +
    Array.from({ length: 70 }, () => `<i class="confetti" style="left:${Math.random() * 100}%;background:hsl(${Math.random() * 360},90%,60%);animation-duration:${2 + Math.random() * 3}s;animation-delay:${Math.random() * 2}s"></i>`).join("");
}
