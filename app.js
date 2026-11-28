"use strict";

const $ = (selector) => document.querySelector(selector);
const token = $('meta[name="workbench-token"]').content;
let mode = "original";
let products = [];
let sample = false;
let previews = [];
let current = null;
let signature = "";
let view = "create";
let busy = false;
let config;
let toastTimer;
const labels = {
  drafting: "Codex 正在写脚本", draft_ready: "待人工审核", draft_error: "脚本任务失败",
  storyboarding: "Codex 正在写分镜", story_ready: "分镜已完成", story_error: "分镜任务失败",
  preparing: "正在检查和准备提交素材", prepare_error: "素材准备失败", confirm_ready: "等待付费确认",
  generating: "火山方舟任务执行中", resume_ready: "可继续查询原任务", verify_required: "须核对本次提交",
  failed: "火山方舟任务未成功", done: "成片已保存",
};
const running = new Set(["drafting", "storyboarding", "preparing", "generating"]);
const stepFor = {
  drafting: 0, draft_error: 0, draft_ready: 1, storyboarding: 2, story_ready: 2, story_error: 2,
  preparing: 3, prepare_error: 3, confirm_ready: 3, generating: 3, resume_ready: 3,
  verify_required: 3, failed: 3, done: 3,
};
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c]));

function note(message) {
  clearTimeout(toastTimer);
  $("#notice").textContent = message;
  $("#notice").hidden = false;
  toastTimer = setTimeout(() => { $("#notice").hidden = true; }, 6500);
}

async function api(path, data) {
  const options = data === undefined ? {} : {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Workbench-Token": token },
    body: JSON.stringify(data),
  };
  const response = await fetch(path, options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
  return result;
}

function stage(n) {
  document.querySelectorAll(".steps li").forEach((li, index) => {
    li.classList.toggle("passed", index < n);
    li.classList.toggle("current", index === n);
    if (index === n) li.setAttribute("aria-current", "step");
    else li.removeAttribute("aria-current");
  });
}

async function navigate(next) {
  view = next;
  for (const [name, section] of Object.entries({ create: "#home", jobs: "#jobs-view", sample: "#sample-view" })) {
    $(section).hidden = name !== next;
  }
  document.querySelectorAll(".nav").forEach((button) => {
    button.classList.toggle("active", button.dataset.view === next);
  });
  $("#crumb").textContent = { create: "视频创作", jobs: "任务记录", sample: "成片示例" }[next];
  if (next === "jobs") await listJobs();
  if (next !== "sample") $("#sample-video").pause();
  else if (!$("#sample-video").src) $("#sample-video").src = "/sample/video.mp4";
}

async function listJobs() {
  const { jobs } = await api("/api/jobs");
  $("#jobs-list").innerHTML = jobs.length ? jobs.map((job) => `
    <div class="job-row"><div><strong>${esc(job.id)}</strong>
      <small>${esc(job.platform)} · ${esc(labels[job.state] || job.state)} · ${esc(job.updated ? new Date(job.updated).toLocaleString("zh-CN") : "")}</small>
    </div><button type="button" data-job="${esc(job.id)}">打开任务</button></div>`).join("") :
    '<p class="soft">暂无任务。可以在创作工作台新建一个项目。</p>';
}

function selectMode(next) {
  mode = next;
  document.querySelectorAll(".mode").forEach((button) => {
    const selected = button.dataset.mode === mode;
    button.classList.toggle("selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  $("#reference-block").hidden = mode !== "reference";
}

function updateProducts(files, useSample = false) {
  if (files.length > 4) return note("商品图片最多 4 张。");
  if (files.some((file) => !["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 6 * 1024 * 1024)) {
    return note("请使用不超过 6 MB 的 JPG、PNG 或 WEBP 图片。");
  }
  previews.forEach(URL.revokeObjectURL);
  previews = files.map((file) => URL.createObjectURL(file));
  products = files;
  sample = useSample;
  if (sample) $("#products").value = "";
  const sources = sample ? ["/sample/product.jpg"] : previews;
  $("#product-preview").innerHTML = sources.map((src, i) =>
    `<img src="${esc(src)}" alt="商品图 ${i + 1}">`).join("");
  $("#product-preview").hidden = !sources.length;
  $("#upload-label").textContent = sample ? "已载入示例商品" : products.length ?
    `已选择 ${products.length} 张 · 点击替换` : "点击或拖放商品图片";
}

function toBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("读取本地素材失败。"));
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.readAsDataURL(file);
  });
}

async function create(event) {
  event.preventDefault();
  if (busy) return;
  if (!products.length && !sample) return note("请先选择商品图片。");
  const files = mode === "reference" ? [...$("#reference").files] : [];
  const video = files.length === 1 && files[0].type === "video/mp4" ? files[0] : null;
  if (mode === "reference" && !files.length) return note("请添加一个参考视频或关键帧。");
  if (video && video.size > 30 * 1024 * 1024) return note("参考视频最多 30 MB。");
  if (!video && (files.length > 6 || files.some((file) => !file.type.startsWith("image/") || file.size > 4 * 1024 * 1024))) {
    return note("请选择一个 MP4 或最多 6 张关键帧，每张最多 4 MB。");
  }
  if ([...files, ...products].reduce((sum, file) => sum + file.size, 0) > 41 * 1024 * 1024) {
    return note("单次上传合计最多 41 MB。");
  }
  const submit = event.submitter || $("#create-form button[type=submit]");
  busy = submit.disabled = true;
  try {
    const result = await api("/api/jobs", {
      demo: sample,
      brief: $("#brief").value,
      duration: Number($("#duration").value),
      platform: $("#platform").value,
      images: await Promise.all(products.map(toBase64)),
      frames: video ? [] : await Promise.all(files.map(toBase64)),
      reference: video ? await toBase64(video) : null,
    });
    await openJob(result.id);
  } finally {
    busy = submit.disabled = false;
  }
}

function article(text) {
  const lines = text.split(/\r?\n/);
  const out = [];
  let block = [];
  let code = false;
  const inline = (value) => esc(value).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  for (const line of lines) {
    if (line.startsWith("```")) {
      if (code) out.push(`<pre>${esc(block.join("\n"))}</pre>`);
      block = [];
      code = !code;
      continue;
    }
    if (code) {
      block.push(line);
      continue;
    }
    if (!line.startsWith("|") && block.length) {
      out.push(table(block, inline));
      block = [];
    }
    if (line.startsWith("|")) block.push(line);
    else if (line.startsWith("#")) out.push(`<h4>${inline(line.replace(/^#+\s*/, ""))}</h4>`);
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  if (block.length) out.push(code ? `<pre>${esc(block.join("\n"))}</pre>` : table(block, inline));
  return `<div class="article">${out.join("")}</div>`;
}

function table(rows, inline) {
  return `<table>${rows.filter((row) => !/^[| :\-]+$/.test(row)).map((row, i) => {
    const tag = i ? "td" : "th";
    return `<tr>${row.replace(/^\||\|$/g, "").split("|").map((value) => `<${tag}>${inline(value.trim())}</${tag}>`).join("")}</tr>`;
  }).join("")}</table>`;
}

function settings(job) {
  const q = job.quote || {};
  return `<section class="block"><h3>生成设置</h3>
    <div class="settings">
      <label>片段<select id="kind"><option value="formal"${q.kind === "formal" ? " selected" : ""}>正式成片 · ${job.duration} 秒</option><option value="trial"${q.kind === "trial" ? " selected" : ""}>试片 · 4 秒</option></select></label>
      <label>分辨率<select id="resolution"><option>480p</option><option${q.resolution === "720p" ? " selected" : ""}>720p</option></select></label>
      <label>声音<select id="sound"><option value="bgm">纯音乐 BGM</option><option value="silent"${q.sound === "silent" ? " selected" : ""}>静音</option></select></label>
    </div>
    <button type="button" data-action="quote">检查素材并获取报价</button>
  </section>`;
}

function quoteCard(job) {
  const q = job.quote;
  return `<section class="block"><h3>提交素材与报价</h3>
    <p class="soft">${esc(config?.model || "Seedance 2.0 Fast")} · ${q.duration} 秒 · ${esc(q.resolution)} ·
    ${q.sound === "bgm" ? "纯音乐 BGM" : "静音"} · 预计 ¥${Number(q.cost).toFixed(2)}</p>
    <div class="thumbs">${job.submitted.map((url, i) => `<a href="${esc(url)}" target="_blank" rel="noreferrer"><img src="${esc(url)}" alt="提交图片 ${i + 1}"></a>`).join("")}</div>
    <label class="consent"><input id="inspected" type="checkbox">我已查看实际提交图片，确认商品细节、使用授权与平台素材要求。</label>
    <div class="actions"><button class="primary" type="button" data-action="review-pay">查看并确认费用</button></div>
  </section>`;
}

function output(job) {
  if (!job.video) return "";
  const review = job.review;
  return `<section class="block"><h3>生成结果</h3>
    <video src="${esc(job.video)}" preload="metadata" controls playsinline></video>
    <div class="actions"><a href="${esc(job.video)}" download="fashion-video-${esc(job.id)}.mp4">下载 MP4 ↓</a></div>
    ${review ? `<p class="soft">${esc(review.duration)} 秒 · ${esc(review.width)} × ${esc(review.height)} · ${esc(review.audio_streams)} 条音轨</p>` : ""}
    <p class="soft">技术检查已通过。请播放复查商品、人物、场景与声音。</p>
    ${job.quote?.kind === "trial" ? '<div class="actions"><button type="button" data-action="formal">沿用已审稿制作正片</button></div>' : ""}
  </section>`;
}

function render(job) {
  current = job;
  $("#create-form").hidden = true;
  $("#task-panel").hidden = false;
  stage(stepFor[job.state] || 0);
  const draftActions = job.state === "draft_ready" ? `
      <textarea id="feedback" rows="2" maxlength="2000" aria-label="修改意见" placeholder="填写需要调整的镜头或说法"></textarea>
      <div class="actions"><button class="primary" type="button" data-action="approve">脚本通过 · 生成分镜</button>
      <button type="button" data-action="revise">按意见改稿</button></div>` :
    job.state === "story_error" ? '<div class="actions"><button type="button" data-action="approve">用已审稿重试分镜</button></div>' : "";
  const taskInfo = job.task?.task_id ?
    `<p class="task-meta">方舟任务 ${esc(job.task.task_id)} · ${esc(job.task.status)}</p>` : "";
  $("#task-panel").innerHTML = `
    <div class="task-heading"><h2>${esc(labels[job.state])}</h2><button type="button" data-action="new">新建创作</button></div>
    <p class="task-meta">${esc(job.platform)} · ${job.duration} 秒 · ${job.reference ? "参考视频创作" : "商品图创作"} · ${esc(job.id)}</p>
    ${taskInfo}
    <div class="task-body">
      ${running.has(job.state) ? `<div class="progress">${esc(labels[job.state])}。关闭页面后可从任务记录继续。</div>` : ""}
      ${job.error ? `<div class="task-error" role="alert">${esc(job.error)}</div>` : ""}
      ${job.state === "draft_error" ? '<div class="actions"><button type="button" data-action="revise">重试写稿</button></div>' : ""}
      ${job.state === "verify_required" ? '<p class="soft">提交结果未知。请到方舟控制台核对原任务；此工作台会保留记录并阻止本项目再次扣费。</p>' : ""}
      ${job.state === "resume_ready" ? '<div class="actions"><button type="button" data-action="resume">继续查询这一次任务</button></div>' : ""}
      ${output(job)}
      ${job.state === "confirm_ready" ? quoteCard(job) : ""}
      ${["story_ready", "confirm_ready", "prepare_error"].includes(job.state) ? settings(job) : ""}
      ${job.storyboard ? `<section class="block"><h3>图生视频分镜与提示词</h3>${article(job.storyboard)}</section>` : ""}
      ${job.draft ? `<section class="block"><h3>${job.state === "draft_ready" ? "待审核脚本" : "商品脚本"}</h3>${article(job.draft)}${draftActions}</section>` : ""}
    </div>`;
}

async function refresh(id, force = false) {
  const job = await api(`/api/jobs/${id}`);
  if (current?.id !== id && !force) return;
  const next = JSON.stringify([job.state, job.updated, job.error, job.task, job.quote?.token]);
  if (force || next !== signature) {
    signature = next;
    render(job);
  }
}

async function openJob(id) {
  await navigate("create");
  await refresh(id, true);
}

async function mutate(action, data) {
  if (!current || busy) return;
  const id = current.id;
  busy = true;
  try {
    await api(`/api/jobs/${id}/${action}`, data);
    await refresh(id);
  } finally {
    busy = false;
  }
}

async function action(name) {
  if (name === "new") {
    current = null;
    signature = "";
    $("#create-form").reset();
    $("#create-form").hidden = false;
    $("#task-panel").hidden = true;
    updateProducts([]);
    selectMode("original");
    stage(0);
  } else if (name === "approve") {
    await mutate(name, { hash: current.draft_hash });
  } else if (name === "revise") {
    await mutate(name, { feedback: $("#feedback")?.value || "" });
  } else if (name === "quote") {
    await mutate(name, { kind: $("#kind").value, resolution: $("#resolution").value, sound: $("#sound").value });
  } else if (name === "review-pay") {
    if (!$("#inspected").checked) return note("请先查看提交图并勾选确认。");
    const q = current.quote;
    $("#pay-message").textContent = `本次使用 Seedance 2.0 Fast，生成 1 次 ${q.duration} 秒视频，分辨率为 ${q.resolution}，声音为${q.sound === "bgm" ? "纯音乐 BGM" : "静音"}，预计费用 ${Number(q.cost).toFixed(2)} 元，是否确认生成？`;
    $("#price-link").href = config.pricing;
    $("#pay-dialog").showModal();
  } else if (name === "resume") {
    await mutate(name, {});
  } else if (name === "formal" && !busy) {
    busy = true;
    try {
      const result = await api(`/api/jobs/${current.id}/formal`, {});
      await openJob(result.id);
    } finally {
      busy = false;
    }
  }
}

async function init() {
  config = await api("/api/config");
  $("#runtime-label").textContent = config.ready ? "本地运行环境就绪" : "执行环境待检查";
  $("#runtime-dot").classList.toggle("on", config.ready);
  const h = config.history;
  const chips = `<span class="success">${h.status === "succeeded" ? "已生成" : esc(h.status)}</span>
    <span>${esc(h.duration)} 秒</span><span>${esc(h.resolution)}</span><span>${h.generate_audio ? "有音轨" : "静音"}</span>
    <small>任务 ${esc(h.task_id)}</small>`;
  $("#sample-stats").innerHTML = chips;
  $("#sample-detail").innerHTML = chips;
}

document.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  if (button.dataset.view) navigate(button.dataset.view).catch((error) => note(error.message));
  if (button.dataset.mode) selectMode(button.dataset.mode);
  if (button.dataset.job) openJob(button.dataset.job).catch((error) => note(error.message));
  if (button.dataset.action) action(button.dataset.action).catch((error) => note(error.message));
  if (button.hasAttribute("data-play")) {
    navigate("sample").then(() => $("#sample-video").play()).catch((error) => note(error.message));
  }
});
$("#use-sample").addEventListener("click", () => updateProducts([], true));
$("#products").addEventListener("change", (event) => updateProducts([...event.target.files]));
$("#create-form").addEventListener("submit", (event) => create(event).catch((error) => note(error.message)));
const zone = $("#product-zone");
zone.addEventListener("dragover", (event) => { event.preventDefault(); zone.classList.add("drag"); });
zone.addEventListener("dragleave", () => zone.classList.remove("drag"));
zone.addEventListener("drop", (event) => {
  event.preventDefault();
  zone.classList.remove("drag");
  updateProducts([...event.dataTransfer.files]);
});
$("#cancel-pay").addEventListener("click", () => $("#pay-dialog").close());
$("#submit-pay").addEventListener("click", async (event) => {
  if (busy || !current?.quote) return;
  const button = event.currentTarget;
  button.disabled = true;
  try {
    await mutate("confirm", { token: current.quote.token, inspected: $("#inspected")?.checked === true });
    $("#pay-dialog").close();
  } catch (error) {
    note(error.message);
  } finally {
    button.disabled = false;
  }
});
setInterval(() => {
  if (current && view === "create" && !busy && running.has(current.state)) {
    refresh(current.id).catch((error) => note(error.message));
  }
}, 2200);
selectMode(mode);
stage(0);
init().catch((error) => note(error.message));
