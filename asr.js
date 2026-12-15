/* 手机本地语音识别：浏览器自带的识别用不了时（安卓手机的识别要连谷歌，国内连不上），用开源模型 Whisper 在手机上识别录音。
   模型和运行库都放在本站 asr/ 下（不依赖国外网站）：asr/lib/ 是 transformers.js 3.5.1 和 onnxruntime，asr/models/whisper-base/ 是约 77 MB 的模型。
   第一次要用时先问一句再下载，下载后存在手机里（离线缓存 guide-asr），之后不再下载。
   入口：window.asrTranscribe(blob, lang) → 识别出的文字；用户不同意下载或识别失败时返回 null。
   本机记录（localStorage）：asrOk 是否同意过下载。 */
'use strict';
(function () {
  let pipe = null, loading = null;
  const bar = () => {
    let el = document.getElementById('asr-bar');
    if (!el) { el = h('div', { id: 'asr-bar', class: 'asr-bar', role: 'status' }); document.body.appendChild(el); }
    return el;
  };
  const show = t => { const el = bar(); el.textContent = t; el.hidden = false; };
  const hide = () => { const el = document.getElementById('asr-bar'); if (el) el.hidden = true; };

  async function load() {
    if (pipe) return pipe;
    if (loading) return loading;
    loading = (async () => {
      show('正在准备识别…');
      const T = await import(new URL('asr/lib/transformers.min.js', location.href).href);
      T.env.allowRemoteModels = false;
      T.env.allowLocalModels = true;
      T.env.localModelPath = new URL('asr/models/', location.href).href;
      T.env.backends.onnx.wasm.wasmPaths = new URL('asr/lib/', location.href).href;
      T.env.backends.onnx.wasm.numThreads = 1; // 网页没有跨源隔离，用不了多线程
      const prog = {};
      pipe = await T.pipeline('automatic-speech-recognition', 'whisper-base', {
        dtype: 'q8', device: 'wasm',
        progress_callback: p => {
          if (p.status === 'progress' && p.total) {
            prog[p.file] = [p.loaded, p.total];
            const v = Object.values(prog), lo = v.reduce((a, x) => a + x[0], 0), to = v.reduce((a, x) => a + x[1], 0);
            if (to > 5e6) show(`正在下载识别模型 ${Math.round(lo / to * 100)}%（只下载这一次）`);
          }
        }
      });
      return pipe;
    })();
    try { return await loading; } catch (e) { pipe = null; throw e; } finally { loading = null; }
  }

  async function decode(blob) {
    const AC = window.AudioContext || window.webkitAudioContext;
    let ac;
    try { ac = new AC({ sampleRate: 16000 }); } catch (e) { ac = new AC(); }
    const buf = await ac.decodeAudioData(await blob.arrayBuffer());
    ac.close && ac.close().catch(() => { });
    let data = buf.getChannelData(0);
    if (buf.sampleRate !== 16000) { // 部分浏览器不能指定采样率：自己降到 16 kHz
      const r = buf.sampleRate / 16000, out = new Float32Array(Math.floor(data.length / r));
      for (let i = 0; i < out.length; i++) out[i] = data[Math.floor(i * r)];
      data = out;
    }
    return data;
  }

  window.asrTranscribe = async function (blob, lang) {
    if (!blob || !window.WebAssembly) return null;
    if (!store.get('asrOk', false)) {
      if (!confirm('这台手机不能直接识别语音。要用手机本地识别给录音打分，第一次需要下载约 100 MB 的识别模型（之后不用再下载），建议连 Wi-Fi。现在下载吗？')) return null;
      store.set('asrOk', true);
    }
    try {
      const p = await load();
      show('正在识别录音…');
      const audio = await decode(blob);
      const out = await p(audio, { language: lang && lang.startsWith('zh') ? 'chinese' : 'english', task: 'transcribe', chunk_length_s: 30, stride_length_s: 5 });
      hide();
      return String((out && out.text) || '').trim();
    } catch (e) {
      show('识别没有成功：' + (e && e.message || e));
      setTimeout(hide, 4000);
      return null;
    }
  };
})();
