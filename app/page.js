"use client";
import { useEffect, useState, useCallback } from "react";
import { supabase } from "../lib/supabase";

const CATS = [
  "Аналізи",
  "Висновки",
  "Рецепти",
  "Виписки",
  "Рентген",
  "УЗД/КТ/МРТ",
  "Інше",
];
const ORGANS = [
  "Серце і судини",
  "Легені",
  "Шлунок і кишечник",
  "Печінка і підшлункова",
  "Нирки і сечовивідні шляхи",
  "Щитоподібна та ендокринна",
  "Кістки, суглоби, хребет",
  "Нервова система",
  "Очі",
  "ЛОР",
  "Шкіра",
  "Гінекологія / урологія",
  "Кров",
  "Зуби",
  "Загальне",
];
const isPdf = (p) => p?.toLowerCase().endsWith(".pdf");

async function shrink(file, max = 1600) {
  if (!file.type.startsWith("image/")) return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.8));
    return blob && blob.size < file.size
      ? new File([blob], "doc.jpg", { type: "image/jpeg" })
      : file;
  } catch {
    return file;
  }
}

async function callOcr(id) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const r = await fetch("/api/ocr", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer " + session.access_token,
    },
    body: JSON.stringify({ id }),
  });
  const j = await r.json().catch(() => ({}));
  return r.ok
    ? { text: j.text }
    : { error: j.error || "Помилка розпізнавання" };
}

const toast = (t) =>
  window.dispatchEvent(new CustomEvent("toast", { detail: t }));

export default function Page() {
  const [user, setUser] = useState(undefined),
    [t, setT] = useState("");
  useEffect(() => {
    supabase.auth
      .getSession()
      .then(({ data }) => setUser(data.session?.user ?? null));
    const { data: l } = supabase.auth.onAuthStateChange((_e, s) =>
      setUser(s?.user ?? null),
    );
    return () => l.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    let id;
    const h = (e) => {
      setT(e.detail);
      clearTimeout(id);
      id = setTimeout(() => setT(""), 3000);
    };
    window.addEventListener("toast", h);
    return () => {
      window.removeEventListener("toast", h);
      clearTimeout(id);
    };
  }, []);
  if (user === undefined) return <p className="c">…</p>;
  return (
    <div className="w">
      {user ? <Home /> : <Auth />}
      {t && <div className="toast">{t}</div>}
    </div>
  );
}

function Auth() {
  const [mode, setMode] = useState("in"),
    [email, setEmail] = useState(""),
    [pw, setPw] = useState("");
  const [show, setShow] = useState(false),
    [msg, setMsg] = useState(""),
    [ok, setOk] = useState(false),
    [busy, setBusy] = useState(false);
  const go = async () => {
    setMsg("");
    setOk(false);
    setBusy(true);
    const { error, data } =
      mode === "in"
        ? await supabase.auth.signInWithPassword({ email, password: pw })
        : await supabase.auth.signUp({ email, password: pw });
    setBusy(false);
    if (error) return setMsg(error.message);
    if (mode === "up" && !data.session) {
      setOk(true);
      return setMsg(
        "✅ Акаунт створено. Перевірте пошту, підтвердіть email і увійдіть.",
      );
    }
    toast(
      mode === "in" ? "✅ Вхід виконано" : "✅ Акаунт створено, ви увійшли",
    );
  };
  return (
    <>
      <h1>🩺 Сімейна медкартка</h1>
      <div className="card">
        <input
          type="email"
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <div className="pw">
          <input
            type={show ? "text" : "password"}
            placeholder="Пароль (мін. 6 символів)"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
          />
          <button
            type="button"
            className="eye"
            aria-label="Показати пароль"
            onClick={() => setShow(!show)}
          >
            {show ? "🙈" : "👁️"}
          </button>
        </div>
        <button disabled={busy} onClick={go}>
          {busy ? "Зачекайте…" : mode === "in" ? "Увійти" : "Зареєструватись"}
        </button>
        <button
          className="g"
          onClick={() => {
            setMode(mode === "in" ? "up" : "in");
            setMsg("");
          }}
        >
          {mode === "in" ? "Створити акаунт" : "Вже є акаунт"}
        </button>
        {msg && <p className={ok ? "okm" : "err"}>{msg}</p>}
      </div>
    </>
  );
}

function Home() {
  const [fam, setFam] = useState(undefined);
  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("family_users")
      .select("families(id,name,invite_code)")
      .limit(1);
    const f = data?.[0]?.families ?? null;
    setFam(f);
    return { fam: f, error: error?.message };
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  if (fam === undefined) return <p className="c">…</p>;
  return fam ? <Family fam={fam} /> : <Setup onDone={load} />;
}

function Setup({ onDone }) {
  const [name, setName] = useState(""),
    [code, setCode] = useState(""),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false);
  const run = async (fn, args, okMsg) => {
    setErr("");
    setBusy(true);
    const { data, error } = await supabase.rpc(fn, args);
    if (error) {
      setBusy(false);
      return setErr("Помилка: " + error.message);
    }
    const r = await onDone();
    setBusy(false);
    if (r.error) return setErr("Не вдалося завантажити родину: " + r.error);
    if (!r.fam)
      return setErr(
        "Родину створено (id " +
          data +
          "), але вона не відображається. Надішліть цей текст розробнику.",
      );
    toast(okMsg);
  };
  return (
    <>
      <h1>Родина</h1>
      <div className="card">
        <b>Створити нову</b>
        <input
          placeholder="Назва (напр. Родина Коваленків)"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button
          disabled={busy}
          onClick={() =>
            name.trim()
              ? run(
                  "create_family",
                  { fname: name.trim() },
                  "✅ Родину створено",
                )
              : setErr("Введіть назву родини")
          }
        >
          {busy ? "Зачекайте…" : "Створити"}
        </button>
      </div>
      <div className="card">
        <b>Приєднатись за кодом</b>
        <input
          placeholder="Код запрошення"
          value={code}
          onChange={(e) => setCode(e.target.value.trim())}
        />
        <button
          className="g"
          disabled={busy}
          onClick={() =>
            code
              ? run("join_family", { code }, "✅ Ви приєднались до родини")
              : setErr("Введіть код запрошення")
          }
        >
          Приєднатись
        </button>
      </div>
      {err && <p className="err">{err}</p>}
      <button className="g" onClick={() => supabase.auth.signOut()}>
        Вийти
      </button>
    </>
  );
}

function Family({ fam }) {
  const [people, setPeople] = useState([]),
    [pid, setPid] = useState(null),
    [docs, setDocs] = useState([]);
  const [cat, setCat] = useState("Усі"),
    [adding, setAdding] = useState(false),
    [view, setView] = useState(null),
    [err, setErr] = useState("");
  const [pf, setPf] = useState(null),
    [tab, setTab] = useState("docs"),
    [q, setQ] = useState(""),
    [rem, setRem] = useState([]),
    [busy, setBusy] = useState(false),
    [fo, setFo] = useState(""),
    [fd, setFd] = useState(""),
    [fy, setFy] = useState(""),
    [vp, setVp] = useState(null),
    [avatar, setAvatar] = useState(null),
    [edit, setEdit] = useState(null);

  const loadPeople = useCallback(async () => {
    const { data } = await supabase
      .from("people")
      .select("*")
      .eq("family_id", fam.id)
      .order("created_at");
    setPeople(data || []);
    setPid((p) => p ?? data?.[0]?.id ?? null);
  }, [fam.id]);
  const loadDocs = useCallback(async () => {
    if (!pid) return setDocs([]);
    const { data } = await supabase
      .from("documents")
      .select("*")
      .eq("person_id", pid)
      .order("doc_date", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false });
    const list = data || [];
    const { data: urls } = list.length
      ? await supabase.storage.from("docs").createSignedUrls(
          list.map((d) => d.path),
          3600,
        )
      : { data: [] };
    setDocs(list.map((d, i) => ({ ...d, url: urls?.[i]?.signedUrl })));
  }, [pid]);
  useEffect(() => {
    loadPeople();
  }, [loadPeople]);
  useEffect(() => {
    loadDocs();
  }, [loadDocs]);
  const loadRem = useCallback(async () => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    const { data } = await supabase
      .from("documents")
      .select("id,title,person_id,remind_on")
      .eq("family_id", fam.id)
      .not("remind_on", "is", null)
      .lte("remind_on", d.toISOString().slice(0, 10))
      .order("remind_on");
    setRem(data || []);
  }, [fam.id]);
  useEffect(() => {
    loadRem();
  }, [loadRem]);

  const addPerson = () => setPf("new");
  const cur = people.find((p) => p.id === pid);
  useEffect(() => {
    setAvatar(null);
    if (cur?.avatar_path)
      supabase.storage
        .from("docs")
        .createSignedUrl(cur.avatar_path, 3600)
        .then(({ data }) => setAvatar(data?.signedUrl || null));
  }, [cur?.avatar_path]);
  useEffect(() => {
    if (!pid) return;
    let seen = false;
    try {
      seen = !!localStorage.getItem(`vp:${pid}:${today()}`);
    } catch {}
    if (seen) return;
    supabase
      .from("vitals")
      .select("id")
      .eq("person_id", pid)
      .gte("measured_at", today())
      .limit(1)
      .then(({ data }) => {
        if (!data?.length) setVp(pid);
      });
  }, [pid]);
  const del = async (d) => {
    if (!confirm("Видалити документ?")) return;
    await supabase.storage.from("docs").remove([d.path]);
    await supabase.from("documents").delete().eq("id", d.id);
    setView(null);
    loadDocs();
    loadRem();
  };
  const ocr = async (d) => {
    setBusy(true);
    setErr("");
    const r = await callOcr(d.id);
    setBusy(false);
    if (r.error) return setErr(r.error);
    setView({ ...d, ocr_text: r.text });
    loadDocs();
  };
  const extract = async (d) => {
    setBusy(true);
    setErr("");
    const r = await callExtract(d.id);
    setBusy(false);
    if (r.error) return setErr(r.error);
    toast(`✅ Витягнуто показників: ${r.count}`);
  };
  const ql = q.trim().toLowerCase();
  const catEff = tab === "xray" ? "Рентген" : cat;
  const yr = (d) => (d.doc_date || d.created_at || "").slice(0, 4);
  const doctors = [
    ...new Set(docs.map((d) => d.doctor).filter(Boolean)),
  ].sort();
  const years = [...new Set(docs.map(yr).filter(Boolean))].sort().reverse();
  const shown = docs.filter(
    (d) =>
      (catEff === "Усі" || d.category === catEff) &&
      (!fo || d.organ === fo) &&
      (!fd || d.doctor === fd) &&
      (!fy || yr(d) === fy) &&
      (!ql ||
        `${d.title || ""} ${d.category || ""} ${d.doctor || ""} ${d.clinic || ""} ${d.organ || ""} ${d.ocr_text || ""}`
          .toLowerCase()
          .includes(ql)),
  );

  return (
    <>
      <h1>🩺 {fam.name}</h1>
      {rem.length > 0 && (
        <div className="card">
          <b>⏰ Нагадування</b>
          {rem.map((r) => (
            <div key={r.id} className="row" style={{ marginTop: 8 }}>
              <div style={{ flex: 1 }}>
                <b>{r.title || "Документ"}</b>
                <div className="mut">
                  {people.find((p) => p.id === r.person_id)?.name} ·{" "}
                  {r.remind_on}
                </div>
              </div>
              <button
                style={{ width: "auto", margin: 0 }}
                onClick={async () => {
                  await supabase
                    .from("documents")
                    .update({ remind_on: null })
                    .eq("id", r.id);
                  loadRem();
                }}
              >
                Готово
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="chips">
        {people.map((p) => (
          <button
            key={p.id}
            className={p.id === pid ? "on" : ""}
            onClick={() => setPid(p.id)}
          >
            {p.name}
          </button>
        ))}
        <button onClick={addPerson}>＋ Додати</button>
      </div>
      {cur && (
        <div className="card row" onClick={() => setPf(cur.id)}>
          {avatar ? <img src={avatar} alt="" /> : <div className="th">👤</div>}
          <div>
            <b>{cur.name}</b>
            <div className="mut">
              {[ageText(cur.birth_date), SEX[cur.sex]]
                .filter(Boolean)
                .join(" · ") || "Додайте дату народження, стать, зріст і вагу"}
            </div>
          </div>
        </div>
      )}
      {cur && (
        <button className="g" onClick={() => setVp(pid)}>
          🌡️ Записати тиск і температуру
        </button>
      )}
      {pid && (
        <div className="chips">
          <button
            className={tab === "docs" ? "on" : ""}
            onClick={() => setTab("docs")}
          >
            📄 Документи
          </button>
          <button
            className={tab === "labs" ? "on" : ""}
            onClick={() => setTab("labs")}
          >
            🧪 Показники
          </button>
          <button
            className={tab === "xray" ? "on" : ""}
            onClick={() => setTab("xray")}
          >
            🩻 Рентген
          </button>
        </div>
      )}
      {pid && tab === "labs" && <Labs pid={pid} />}
      {pid && (tab === "docs" || tab === "xray") && (
        <>
          <button onClick={() => setAdding(true)}>📷 Додати документ</button>
          <input
            placeholder="🔍 Пошук за назвою чи текстом"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {tab === "docs" && (
            <div className="chips">
              {["Усі", ...CATS].map((c) => (
                <button
                  key={c}
                  className={c === cat ? "on" : ""}
                  onClick={() => setCat(c)}
                >
                  {c}
                </button>
              ))}
            </div>
          )}
          <div className="g3">
            <select value={fo} onChange={(e) => setFo(e.target.value)}>
              <option value="">Орган: усі</option>
              {ORGANS.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            <select value={fd} onChange={(e) => setFd(e.target.value)}>
              <option value="">Лікар: усі</option>
              {doctors.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            <select value={fy} onChange={(e) => setFy(e.target.value)}>
              <option value="">Рік: усі</option>
              {years.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </div>
          <div className="mut" style={{ marginBottom: 8 }}>
            Знайдено: {shown.length}
            {(fo || fd || fy || q) && (
              <>
                {" "}
                ·{" "}
                <a
                  onClick={() => {
                    setFo("");
                    setFd("");
                    setFy("");
                    setQ("");
                  }}
                  style={{ color: "var(--ac)" }}
                >
                  скинути фільтри
                </a>
              </>
            )}
          </div>
          {shown.map((d) => (
            <div key={d.id} className="card row" onClick={() => setView(d)}>
              {isPdf(d.path) ? (
                <div className="th">📄</div>
              ) : (
                <img src={d.url} alt="" />
              )}
              <div>
                <b>{d.title || d.category}</b>
                <div className="mut">
                  {[d.category, d.doc_date || "без дати", d.doctor, d.organ]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              </div>
            </div>
          ))}
          {!shown.length && <p className="c">Документів ще немає</p>}
        </>
      )}
      {!pid && <p className="c">Додайте першого члена родини</p>}
      {err && <p className="err">{err}</p>}
      <div className="card mut">
        Код запрошення для родини: <b>{fam.invite_code}</b>
        <br />
        Родичі реєструються й вводять його після входу.
      </div>
      <button className="g" onClick={() => supabase.auth.signOut()}>
        Вийти
      </button>
      {pf && (
        <Profile
          fam={fam}
          person={pf === "new" ? null : people.find((p) => p.id === pf)}
          onClose={async (id) => {
            setPf(null);
            if (id) {
              await loadPeople();
              setPid(id);
            }
          }}
        />
      )}
      {vp && cur && (
        <Vitals fam={fam} person={cur} onClose={() => setVp(null)} />
      )}
      {edit && (
        <EditDoc
          d={edit}
          onClose={(ok) => {
            setEdit(null);
            if (ok) {
              setView(null);
              loadDocs();
            }
          }}
        />
      )}
      {adding && (
        <Upload
          fam={fam}
          pid={pid}
          onClose={(ok) => {
            setAdding(false);
            ok && (loadDocs(), loadRem());
          }}
        />
      )}
      {view && (
        <div className="ov">
          {isPdf(view.path) ? (
            <iframe src={view.url} />
          ) : (
            <img src={view.url} alt="" />
          )}
          {view.ocr_text && <pre>{view.ocr_text}</pre>}
          {err && (
            <p className="err" style={{ background: "#fff", margin: 0 }}>
              {err}
            </p>
          )}
          <button
            className="g"
            style={{ background: "#fff" }}
            disabled={busy}
            onClick={() => ocr(view)}
          >
            {busy
              ? "Зачекайте…"
              : view.ocr_text
                ? "Розпізнати знову"
                : "🔎 Розпізнати текст"}
          </button>
          <button
            className="g"
            style={{ background: "#fff" }}
            disabled={busy}
            onClick={() => extract(view)}
          >
            🧪 Витягнути показники
          </button>
          <button
            className="g"
            style={{ background: "#fff" }}
            onClick={() => setEdit(view)}
          >
            ✏️ Змінити категорію, лікаря, орган
          </button>
          <a href={view.url} target="_blank" rel="noreferrer">
            <button className="g" style={{ background: "#fff" }}>
              Відкрити окремо
            </button>
          </a>
          <button className="d" onClick={() => del(view)}>
            Видалити
          </button>
          <button onClick={() => setView(null)}>Закрити</button>
        </div>
      )}
    </>
  );
}

async function callExtract(id) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const r = await fetch("/api/extract", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer " + session.access_token,
    },
    body: JSON.stringify({ id }),
  });
  const j = await r.json().catch(() => ({}));
  return r.ok
    ? { count: j.count }
    : { error: j.error || "Помилка витягування показників" };
}

async function callClassify(id) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const r = await fetch("/api/classify", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer " + session.access_token,
    },
    body: JSON.stringify({ id }),
  });
  const j = await r.json().catch(() => ({}));
  return r.ok
    ? { category: j.category }
    : { error: j.error || "Помилка визначення категорії" };
}

function Vitals({ fam, person, onClose }) {
  const [c, setC] = useState([]),
    [v, setV] = useState({ sys: "", dia: "", pulse: "", temp: "", glu: "" }),
    [err, setErr] = useState("");
  useEffect(() => {
    supabase
      .from("conditions")
      .select("name")
      .eq("person_id", person.id)
      .then(({ data }) => setC(data || []));
  }, [person.id]);
  const diab = c.some((x) => /діабет|diabet/i.test(x.name));
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const later = () => {
    try {
      localStorage.setItem(`vp:${person.id}:${today()}`, "1");
    } catch {}
    onClose();
  };
  const ok = (x, a, b) => x == null || (x >= a && x <= b);
  const int = (x) => (x == null ? null : Math.round(x));
  const save = async () => {
    const row = {
      family_id: fam.id,
      person_id: person.id,
      sys: int(num(v.sys)),
      dia: int(num(v.dia)),
      pulse: int(num(v.pulse)),
      temp_c: num(v.temp),
      glucose: num(v.glu),
    };
    if (
      [row.sys, row.dia, row.pulse, row.temp_c, row.glucose].every(
        (x) => x == null,
      )
    )
      return setErr("Введіть хоча б одне значення");
    if ((row.sys == null) !== (row.dia == null))
      return setErr("Вкажіть обидва числа тиску");
    if (
      !ok(row.sys, 50, 300) ||
      !ok(row.dia, 30, 200) ||
      !ok(row.pulse, 20, 250) ||
      !ok(row.temp_c, 33, 43) ||
      !ok(row.glucose, 1, 40)
    )
      return setErr("Схоже на помилку вводу, перевірте значення");
    const { error } = await supabase.from("vitals").insert(row);
    if (error) return setErr(error.message);
    toast("✅ Записано");
    later();
  };
  return (
    <div
      className="ov"
      style={{ background: "var(--bg)", overflow: "auto", zIndex: 12 }}
    >
      <h1>🌡️ {person.name}</h1>
      <div className="mut">
        Запишіть виміри зараз. Можна заповнити лише частину полів.
      </div>
      <div className="mut">Тиск (мм рт. ст.) і пульс (уд/хв)</div>
      <div className="g3">
        <input
          type="number"
          inputMode="numeric"
          placeholder="Верхній"
          value={v.sys}
          onChange={set("sys")}
        />
        <input
          type="number"
          inputMode="numeric"
          placeholder="Нижній"
          value={v.dia}
          onChange={set("dia")}
        />
        <input
          type="number"
          inputMode="numeric"
          placeholder="Пульс"
          value={v.pulse}
          onChange={set("pulse")}
        />
      </div>
      <input
        type="number"
        inputMode="decimal"
        step="0.1"
        placeholder="Температура, °C"
        value={v.temp}
        onChange={set("temp")}
      />
      {diab && (
        <input
          type="number"
          inputMode="decimal"
          step="0.1"
          placeholder="Цукор у крові, ммоль/л"
          value={v.glu}
          onChange={set("glu")}
        />
      )}
      {err && <p className="err">{err}</p>}
      <button onClick={save}>Записати</button>
      <button className="g" onClick={later}>
        Пізніше
      </button>
    </div>
  );
}

function EditDoc({ d, onClose }) {
  const [f, setF] = useState({
    title: d.title || "",
    category: d.category || "Інше",
    organ: d.organ || "",
    doctor: d.doctor || "",
    clinic: d.clinic || "",
    doc_date: d.doc_date || "",
  });
  const [err, setErr] = useState("");
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    const { error } = await supabase
      .from("documents")
      .update({
        title: f.title.trim() || null,
        category: f.category,
        organ: f.organ || null,
        doctor: f.doctor.trim() || null,
        clinic: f.clinic.trim() || null,
        doc_date: f.doc_date || null,
      })
      .eq("id", d.id);
    if (error) return setErr(error.message);
    toast("✅ Збережено");
    onClose(true);
  };
  return (
    <div
      className="ov"
      style={{ background: "var(--bg)", overflow: "auto", zIndex: 12 }}
    >
      <h1>Змінити документ</h1>
      <input placeholder="Назва" value={f.title} onChange={set("title")} />
      <select value={f.category} onChange={set("category")}>
        {[...new Set([f.category, ...CATS])].map((c) => (
          <option key={c}>{c}</option>
        ))}
      </select>
      <select value={f.organ} onChange={set("organ")}>
        <option value="">Орган не вказано</option>
        {ORGANS.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
      <input placeholder="Лікар" value={f.doctor} onChange={set("doctor")} />
      <input placeholder="Заклад" value={f.clinic} onChange={set("clinic")} />
      <input type="date" value={f.doc_date} onChange={set("doc_date")} />
      {err && <p className="err">{err}</p>}
      <button onClick={save}>Зберегти</button>
      <button className="g" onClick={() => onClose(false)}>
        Скасувати
      </button>
    </div>
  );
}

const flagOf = (r) =>
  r.value == null
    ? ""
    : r.ref_low != null && r.value < r.ref_low
      ? "lo"
      : r.ref_high != null && r.value > r.ref_high
        ? "hi"
        : "ok";
const FL = { lo: "↓ нижче норми", hi: "↑ вище норми", ok: "норма" };

function Chart({ pts, lo, hi, w = 100, h = 36, big }) {
  const vs = pts.map((p) => p.value);
  let min = Math.min(...vs, lo ?? Infinity),
    max = Math.max(...vs, hi ?? -Infinity);
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const t0 = +new Date(pts[0].d),
    t1 = +new Date(pts[pts.length - 1].d);
  const X = (p, i) =>
    6 +
    (t1 === t0
      ? pts.length > 1
        ? i / (pts.length - 1)
        : 0.5
      : (+new Date(p.d) - t0) / (t1 - t0)) *
      (w - 12);
  const Y = (v) => h - 6 - ((v - min) / (max - min)) * (h - 12);
  const y1 = hi != null ? Y(hi) : 4,
    y2 = lo != null ? Y(lo) : h - 4;
  const last = pts[pts.length - 1];
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      width={big ? "100%" : w}
      height={big ? undefined : h}
      style={{ flex: "none" }}
    >
      {(lo != null || hi != null) && (
        <rect
          x="0"
          width={w}
          y={Math.min(y1, y2)}
          height={Math.abs(y2 - y1)}
          fill="#0f766e"
          opacity="0.15"
        />
      )}
      {pts.length > 1 && (
        <polyline
          fill="none"
          stroke="#0f766e"
          strokeWidth="2"
          points={pts.map((p, i) => `${X(p, i)},${Y(p.value)}`).join(" ")}
        />
      )}
      {pts.map((p, i) => (
        <circle
          key={p.id}
          cx={X(p, i)}
          cy={Y(p.value)}
          r={big ? 4 : 3}
          fill={
            p === last && flagOf(p) !== "ok" && flagOf(p) !== ""
              ? "#b42318"
              : "#0f766e"
          }
        />
      ))}
    </svg>
  );
}

function Labs({ pid }) {
  const [rows, setRows] = useState(null),
    [q, setQ] = useState(""),
    [sel, setSel] = useState(null);
  const load = useCallback(async () => {
    const { data } = await supabase
      .from("lab_results")
      .select("*")
      .eq("person_id", pid)
      .limit(5000);
    setRows(data || []);
  }, [pid]);
  useEffect(() => {
    setRows(null);
    load();
  }, [load]);
  if (!rows) return <p className="c">…</p>;
  const g = {};
  rows.forEach((r) => {
    const k = r.key || r.name.toLowerCase();
    (g[k] = g[k] || []).push({
      ...r,
      d: r.test_date || r.created_at.slice(0, 10),
    });
  });
  const list = Object.entries(g)
    .map(([k, a]) => ({ k, a: a.sort((x, y) => x.d.localeCompare(y.d)) }))
    .filter(
      (x) =>
        !q.trim() ||
        x.a[x.a.length - 1].name.toLowerCase().includes(q.trim().toLowerCase()),
    )
    .sort((x, y) => x.a[0].name.localeCompare(y.a[0].name, "uk"));
  const fmt = (r) =>
    r.value != null
      ? `${r.value}${r.unit ? " " + r.unit : ""}`
      : r.value_text || "—";
  const del = async (id) => {
    if (confirm("Видалити цей показник?")) {
      await supabase.from("lab_results").delete().eq("id", id);
      await load();
      setSel((s0) => s0);
    }
  };
  const cur = sel && list.find((x) => x.k === sel);
  return (
    <>
      <div className="mut" style={{ marginBottom: 8 }}>
        ⚠️ Показники витягнуто автоматично. Звіряйте з оригіналом документа.
      </div>
      <input
        placeholder="🔍 Знайти показник"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {!list.length && (
        <p className="c">
          Показників ще немає. Відкрийте документ з аналізами та натисніть «🧪
          Витягнути показники».
        </p>
      )}
      {list.map(({ k, a }) => {
        const nums = a.filter((r) => r.value != null),
          last = a[a.length - 1],
          prev = nums.length > 1 ? nums[nums.length - 2] : null,
          f = flagOf(last);
        const dp =
          prev && last.value != null && prev.value
            ? Math.round(
                ((last.value - prev.value) / Math.abs(prev.value)) * 100,
              )
            : null;
        return (
          <div key={k} className="card row" onClick={() => setSel(k)}>
            <div style={{ flex: 1 }}>
              <b>{last.name}</b>
              <div>
                {fmt(last)} {f && <span className={`bd ${f}`}>{FL[f]}</span>}
              </div>
              <div className="mut">
                {new Date(last.d).toLocaleDateString("uk-UA")}
                {dp != null && ` · ${dp > 0 ? "+" : ""}${dp}% від попереднього`}
              </div>
            </div>
            {nums.length > 1 && (
              <Chart pts={nums} lo={last.ref_low} hi={last.ref_high} />
            )}
          </div>
        );
      })}
      {cur &&
        (() => {
          const nums = cur.a.filter((r) => r.value != null),
            last = cur.a[cur.a.length - 1];
          const units = new Set(cur.a.map((r) => r.unit).filter(Boolean));
          return (
            <div
              className="ov"
              style={{ background: "var(--bg)", overflow: "auto" }}
            >
              <h1>{last.name}</h1>
              <div className="mut">
                Норма:{" "}
                {last.ref_low != null || last.ref_high != null
                  ? `${last.ref_low ?? "…"} – ${last.ref_high ?? "…"} ${last.unit || ""}`
                  : last.ref_text || "не вказана"}
              </div>
              {units.size > 1 && (
                <p className="err">
                  ⚠️ У різних документах різні одиниці: {[...units].join(", ")}.
                  Порівнюйте обережно.
                </p>
              )}
              {nums.length > 0 && (
                <Chart
                  big
                  w={320}
                  h={150}
                  pts={nums}
                  lo={last.ref_low}
                  hi={last.ref_high}
                />
              )}
              {[...cur.a].reverse().map((r) => (
                <div key={r.id} className="card row">
                  <div style={{ flex: 1 }}>
                    <b>{fmt(r)}</b>{" "}
                    {flagOf(r) && (
                      <span className={`bd ${flagOf(r)}`}>{FL[flagOf(r)]}</span>
                    )}
                    <div className="mut">
                      {new Date(r.d).toLocaleDateString("uk-UA")}
                    </div>
                  </div>
                  <button
                    className="g"
                    style={{ width: "auto", margin: 0, padding: "6px 12px" }}
                    onClick={() => del(r.id)}
                  >
                    ✕
                  </button>
                </div>
              ))}
              <button onClick={() => setSel(null)}>Закрити</button>
            </div>
          );
        })()}
    </>
  );
}

const SEX = { m: "чол.", f: "жін." };
function ageText(bd) {
  if (!bd) return "";
  const b = new Date(bd),
    n = new Date();
  let m =
    (n.getFullYear() - b.getFullYear()) * 12 + n.getMonth() - b.getMonth();
  if (n.getDate() < b.getDate()) m--;
  if (m < 0) return "";
  if (m < 12) return `${m} міс.`;
  const y = Math.floor(m / 12);
  return y < 3 ? `${y} р. ${m % 12} міс.` : `${y} р.`;
}
const today = () => new Date().toISOString().slice(0, 10);
const num = (v) => (v === "" ? null : Number(String(v).replace(",", ".")));

function Profile({ fam, person, onClose }) {
  const isNew = !person;
  const [name, setName] = useState(person?.name || ""),
    [birth, setBirth] = useState(person?.birth_date || ""),
    [sex, setSex] = useState(person?.sex || "");
  const [h, setH] = useState(""),
    [w, setW] = useState(""),
    [hd, setHd] = useState(""),
    [md, setMd] = useState(today());
  const [ms, setMs] = useState([]),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState(null),
    [cons, setCons] = useState([]),
    [cn, setCn] = useState(""),
    [cy, setCy] = useState(""),
    [vt, setVt] = useState([]);
  const loadMs = useCallback(async () => {
    if (!person) return;
    const { data } = await supabase
      .from("measurements")
      .select("*")
      .eq("person_id", person.id)
      .order("measured_on", { ascending: false })
      .order("created_at", { ascending: false });
    setMs(data || []);
  }, [person]);
  useEffect(() => {
    loadMs();
  }, [loadMs]);
  const loadHealth = useCallback(async () => {
    if (!person) return;
    const [a, b] = await Promise.all([
      supabase
        .from("conditions")
        .select("*")
        .eq("person_id", person.id)
        .order("since_year"),
      supabase
        .from("vitals")
        .select("*")
        .eq("person_id", person.id)
        .order("measured_at", { ascending: false })
        .limit(8),
    ]);
    setCons(a.data || []);
    setVt(b.data || []);
  }, [person]);
  useEffect(() => {
    loadHealth();
  }, [loadHealth]);
  const addCon = async () => {
    if (!cn.trim()) return;
    const y = cy ? Math.round(Number(cy)) : null;
    if (y && (y < 1900 || y > new Date().getFullYear()))
      return setErr("Перевірте рік виникнення");
    const { error } = await supabase
      .from("conditions")
      .insert({
        family_id: fam.id,
        person_id: person.id,
        name: cn.trim(),
        since_year: y,
      });
    if (error) return setErr(error.message);
    setCn("");
    setCy("");
    setErr("");
    loadHealth();
  };
  const delCon = async (id) => {
    if (confirm("Видалити?")) {
      await supabase.from("conditions").delete().eq("id", id);
      loadHealth();
    }
  };

  const addMs = async (pid) => {
    const row = {
      family_id: fam.id,
      person_id: pid,
      measured_on: md || today(),
      height_cm: num(h),
      weight_kg: num(w),
      head_cm: num(hd),
    };
    if (row.height_cm == null && row.weight_kg == null && row.head_cm == null)
      return null;
    if (
      (row.height_cm != null && (row.height_cm < 20 || row.height_cm > 250)) ||
      (row.weight_kg != null && (row.weight_kg < 0.5 || row.weight_kg > 400)) ||
      (row.head_cm != null && (row.head_cm < 20 || row.head_cm > 70))
    )
      return {
        message:
          "Перевірте виміри: зріст 20–250 см, вага 0.5–400 кг, голова 20–70 см",
      };
    const { error } = await supabase.from("measurements").insert(row);
    return error;
  };
  const save = async () => {
    if (!name.trim()) return setErr("Введіть ім’я");
    setBusy(true);
    setErr("");
    const f = {
      name: name.trim(),
      birth_date: birth || null,
      sex: sex || null,
    };
    if (photo) {
      const ph = await shrink(photo, 600);
      const ap = `${fam.id}/avatars/${crypto.randomUUID()}.jpg`;
      const u = await supabase.storage
        .from("docs")
        .upload(ap, ph, { contentType: ph.type });
      if (u.error) {
        setBusy(false);
        return setErr(u.error.message);
      }
      f.avatar_path = ap;
    }
    let pid = person?.id;
    if (isNew) {
      const { data, error } = await supabase
        .from("people")
        .insert({ ...f, family_id: fam.id })
        .select("id")
        .single();
      if (error) {
        setBusy(false);
        return setErr(error.message);
      }
      pid = data.id;
    } else {
      const { error } = await supabase.from("people").update(f).eq("id", pid);
      if (error) {
        setBusy(false);
        return setErr(error.message);
      }
    }
    const e2 = await addMs(pid);
    setBusy(false);
    if (e2) return setErr(e2.message);
    toast("✅ Збережено");
    onClose(pid);
  };
  const delMs = async (id) => {
    if (confirm("Видалити вимір?")) {
      await supabase.from("measurements").delete().eq("id", id);
      loadMs();
    }
  };
  const adult =
    birth && new Date().getFullYear() - new Date(birth).getFullYear() >= 18;
  const line = (m) =>
    [
      m.height_cm && `${m.height_cm} см`,
      m.weight_kg && `${m.weight_kg} кг`,
      m.head_cm && `гол. ${m.head_cm} см`,
      adult &&
        m.height_cm &&
        m.weight_kg &&
        `ІМТ ${(m.weight_kg / (m.height_cm / 100) ** 2).toFixed(1)}`,
    ]
      .filter(Boolean)
      .join(" · ");

  return (
    <div className="ov" style={{ background: "var(--bg)", overflow: "auto" }}>
      <h1>{isNew ? "Нова людина" : "Профіль"}</h1>
      <input
        placeholder="Ім’я"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <div className="mut">Дата народження</div>
      <input
        type="date"
        value={birth}
        onChange={(e) => setBirth(e.target.value)}
      />
      <select value={sex} onChange={(e) => setSex(e.target.value)}>
        <option value="">Стать не вказана</option>
        <option value="m">Чоловіча</option>
        <option value="f">Жіноча</option>
      </select>
      <div className="mut">Фото (необов’язково)</div>
      <input
        type="file"
        accept="image/*"
        onChange={(e) => setPhoto(e.target.files[0])}
      />
      <div className="mut">
        Нові виміри (необов’язково){birth ? ` · вік ${ageText(birth)}` : ""}
      </div>
      <input type="date" value={md} onChange={(e) => setMd(e.target.value)} />
      <div className="g3">
        <input
          type="number"
          inputMode="decimal"
          step="0.1"
          placeholder="Зріст, см"
          value={h}
          onChange={(e) => setH(e.target.value)}
        />
        <input
          type="number"
          inputMode="decimal"
          step="0.1"
          placeholder="Вага, кг"
          value={w}
          onChange={(e) => setW(e.target.value)}
        />
        <input
          type="number"
          inputMode="decimal"
          step="0.1"
          placeholder="Голова, см"
          value={hd}
          onChange={(e) => setHd(e.target.value)}
        />
      </div>
      {err && <p className="err">{err}</p>}
      <button disabled={busy} onClick={save}>
        {busy ? "Зачекайте…" : "Зберегти"}
      </button>
      <button className="g" onClick={() => onClose()}>
        Закрити
      </button>
      {!isNew && (
        <>
          <div className="mut">Хронічні захворювання</div>
          {cons.map((c) => (
            <div key={c.id} className="card row">
              <div style={{ flex: 1 }}>
                <b>{c.name}</b>
                <div className="mut">
                  {c.since_year ? `з ${c.since_year} р.` : "рік не вказано"}
                </div>
              </div>
              <button
                className="g"
                style={{ width: "auto", margin: 0, padding: "6px 12px" }}
                onClick={() => delCon(c.id)}
              >
                ✕
              </button>
            </div>
          ))}
          <input
            placeholder="Напр. цукровий діабет 2 типу"
            value={cn}
            onChange={(e) => setCn(e.target.value)}
          />
          <input
            type="number"
            inputMode="numeric"
            placeholder="Рік виникнення"
            value={cy}
            onChange={(e) => setCy(e.target.value)}
          />
          <button className="g" onClick={addCon}>
            ＋ Додати захворювання
          </button>
          {vt.length > 0 && (
            <>
              <div className="mut">Останні вимірювання тиску й температури</div>
              {vt.map((x) => (
                <div key={x.id} className="card">
                  <b>
                    {new Date(x.measured_at).toLocaleString("uk-UA", {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
                  </b>
                  <div className="mut">
                    {[
                      x.sys != null && `${x.sys}/${x.dia}`,
                      x.pulse != null && `пульс ${x.pulse}`,
                      x.temp_c != null && `${x.temp_c} °C`,
                      x.glucose != null && `цукор ${x.glucose}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                </div>
              ))}
            </>
          )}
        </>
      )}
      {ms.length > 0 && (
        <>
          <div className="mut">Історія вимірів</div>
          {ms.map((m) => (
            <div key={m.id} className="card row">
              <div style={{ flex: 1 }}>
                <b>{new Date(m.measured_on).toLocaleDateString("uk-UA")}</b>
                <div className="mut">{line(m)}</div>
              </div>
              <button
                className="g"
                style={{ width: "auto", margin: 0, padding: "6px 12px" }}
                onClick={() => delMs(m.id)}
              >
                ✕
              </button>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

function Upload({ fam, pid, onClose }) {
  const [file, setFile] = useState(null),
    [title, setTitle] = useState(""),
    [category, setCat] = useState("Авто"),
    [remind, setRemind] = useState(""),
    [ocrOn, setOcrOn] = useState(true);
  const [date, setDate] = useState(""),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  const save = async () => {
    if (!file) return setErr("Оберіть файл");
    if (/heic|heif/i.test(file.type + file.name))
      return setErr(
        "Формат HEIC не підтримується. Зробіть знімок у JPEG або PDF.",
      );
    setBusy(true);
    const f = await shrink(file);
    const ext = (f.name.split(".").pop() || "jpg").toLowerCase();
    const path = `${fam.id}/${crypto.randomUUID()}.${ext}`;
    const up = await supabase.storage
      .from("docs")
      .upload(path, f, { contentType: f.type });
    if (up.error) {
      setBusy(false);
      return setErr(up.error.message);
    }
    const { data: row, error } = await supabase
      .from("documents")
      .insert({
        family_id: fam.id,
        person_id: pid,
        title,
        category,
        doc_date: date || null,
        remind_on: remind || null,
        path,
      })
      .select("id")
      .single();
    if (error) {
      setBusy(false);
      return setErr(error.message);
    }
    const c = await callClassify(row.id);
    if (c.error && category === "Авто")
      await supabase
        .from("documents")
        .update({ category: "Інше" })
        .eq("id", row.id);
    if (ocrOn)
      await Promise.all([
        callOcr(row.id),
        (c.category || category) === "Аналізи" ? callExtract(row.id) : null,
      ]);
    setBusy(false);
    toast("✅ Документ збережено");
    onClose(true);
  };
  return (
    <div className="ov" style={{ background: "var(--bg)", overflow: "auto" }}>
      <h1>Новий документ</h1>
      <input
        type="file"
        accept="image/*,application/pdf"
        onChange={(e) => setFile(e.target.files[0])}
      />
      <input
        placeholder="Назва (напр. Загальний аналіз крові)"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <select value={category} onChange={(e) => setCat(e.target.value)}>
        <option value="Авто">🤖 Визначити автоматично</option>
        {CATS.map((c) => (
          <option key={c}>{c}</option>
        ))}
      </select>
      <div className="mut">
        Дата документа (якщо порожньо, ШІ визначить сам)
      </div>
      <input
        type="date"
        value={date}
        onChange={(e) => setDate(e.target.value)}
      />
      <div className="mut">Нагадати (необов’язково, напр. повторний візит)</div>
      <input
        type="date"
        value={remind}
        onChange={(e) => setRemind(e.target.value)}
      />
      <label className="mut">
        <input
          type="checkbox"
          style={{ width: "auto", marginRight: 8 }}
          checked={ocrOn}
          onChange={(e) => setOcrOn(e.target.checked)}
        />
        Розпізнати текст і показники аналізів (Claude)
      </label>
      {err && <p className="err">{err}</p>}
      <button disabled={busy} onClick={save}>
        {busy ? "Завантаження…" : "Зберегти"}
      </button>
      <button className="g" onClick={() => onClose(false)}>
        Скасувати
      </button>
    </div>
  );
}
