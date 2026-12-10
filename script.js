(function () {
  'use strict';

  var Engine = window.NebulockEngine;

  // --------------------------------------------------------------------
  // Settings persistence
  // --------------------------------------------------------------------
  var DEFAULT_SETTINGS = {
    defaultLevel: 'difficult',
    fontSize: 14,
    defaultFilename: 'obfuscated.js',
    autoCopy: false,
  };
  var STORAGE_KEY = 'nebulock:settings';

  function loadSettings() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return Object.assign({}, DEFAULT_SETTINGS);
      var parsed = JSON.parse(raw);
      return Object.assign({}, DEFAULT_SETTINGS, parsed);
    } catch (e) {
      return Object.assign({}, DEFAULT_SETTINGS);
    }
  }

  function saveSettings(settings) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch (e) {
      // Storage unavailable (private browsing, quota) — fail silently.
    }
  }

  var settings = loadSettings();

  // --------------------------------------------------------------------
  // Toasts
  // --------------------------------------------------------------------
  var toastStack = document.getElementById('toast-stack');
  function toast(message, kind) {
    var el = document.createElement('div');
    el.className = 'toast ' + (kind || 'success');
    el.textContent = message;
    toastStack.appendChild(el);
    setTimeout(function () {
      el.remove();
    }, 3200);
  }

  // --------------------------------------------------------------------
  // Tabs
  // --------------------------------------------------------------------
  var navTabs = document.querySelectorAll('.nav-tab');
  var panels = {
    obfuscator: document.getElementById('tab-obfuscator'),
    about: document.getElementById('tab-about'),
    settings: document.getElementById('tab-settings'),
  };
  navTabs.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var tab = btn.getAttribute('data-tab');
      navTabs.forEach(function (b) { b.classList.toggle('active', b === btn); });
      Object.keys(panels).forEach(function (key) {
        panels[key].hidden = key !== tab;
      });
      if (tab === 'obfuscator') {
        setTimeout(function () { inputEditor.refresh(); outputEditor.refresh(); }, 0);
      }
    });
  });

  // --------------------------------------------------------------------
  // CodeMirror editors
  // --------------------------------------------------------------------
  document.getElementById('input-empty').remove();
  document.getElementById('output-empty').remove();

  var inputEditor = CodeMirror(document.getElementById('input-editor-wrap'), {
    mode: 'javascript',
    lineNumbers: true,
    lineWrapping: false,
    styleActiveLine: true,
    placeholder: 'Paste your JavaScript here…',
  });

  var outputEditor = CodeMirror(document.getElementById('output-editor-wrap'), {
    mode: 'javascript',
    lineNumbers: true,
    lineWrapping: false,
    readOnly: true,
  });

  function applyFontSize(px) {
    inputEditor.getWrapperElement().style.fontSize = px + 'px';
    outputEditor.getWrapperElement().style.fontSize = px + 'px';
    inputEditor.refresh();
    outputEditor.refresh();
  }

  function toggleEmptyState(editor, wrapId, text) {
    var wrap = document.getElementById(wrapId);
    var existing = wrap.querySelector('.editor-empty-state');
    var isEmpty = editor.getValue().trim().length === 0;
    if (isEmpty && !existing) {
      var el = document.createElement('div');
      el.className = 'editor-empty-state';
      el.textContent = text;
      wrap.appendChild(el);
    } else if (!isEmpty && existing) {
      existing.remove();
    }
  }

  var outputEmptyText = 'Obfuscated code will appear here';

  inputEditor.on('change', function () {
    toggleEmptyState(inputEditor, 'input-editor-wrap', 'Paste JavaScript, or upload a .js file');
  });
  outputEditor.on('change', function () {
    toggleEmptyState(outputEditor, 'output-editor-wrap', outputEmptyText);
  });
  toggleEmptyState(inputEditor, 'input-editor-wrap', 'Paste JavaScript, or upload a .js file');
  toggleEmptyState(outputEditor, 'output-editor-wrap', outputEmptyText);

  // --------------------------------------------------------------------
  // Level selector + advanced settings (obfuscation options)
  // --------------------------------------------------------------------
  var currentLevel = Engine.LEVEL_PRESETS[settings.defaultLevel] ? settings.defaultLevel : 'difficult';
  var options = Object.assign({}, Engine.LEVEL_PRESETS[currentLevel]);

  var levelButtons = document.querySelectorAll('.level-option');
  var optRename = document.getElementById('opt-rename');
  var optString = document.getElementById('opt-string');
  var optStringHint = document.getElementById('opt-string-hint');
  var optFlatten = document.getElementById('opt-flatten');
  var optDeadcode = document.getElementById('opt-deadcode');
  var optCompact = document.getElementById('opt-compact');

  function reflectOptionsToUI() {
    optRename.checked = options.renameIdentifiers;
    optString.value = options.stringTransform;
    optStringHint.textContent = options.stringTransform === 'none' ? 'Disabled' : options.stringTransform;
    optFlatten.checked = options.controlFlowFlattening;
    optDeadcode.checked = options.deadCodeInjection;
    optCompact.checked = options.compact;
  }

  function setLevel(level) {
    currentLevel = level;
    options = Object.assign({}, Engine.LEVEL_PRESETS[level]);
    levelButtons.forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-level') === level);
    });
    reflectOptionsToUI();
  }

  levelButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      setLevel(btn.getAttribute('data-level'));
    });
  });

  optRename.addEventListener('change', function () { options.renameIdentifiers = optRename.checked; });
  optString.addEventListener('change', function () {
    options.stringTransform = optString.value;
    optStringHint.textContent = options.stringTransform === 'none' ? 'Disabled' : options.stringTransform;
  });
  optFlatten.addEventListener('change', function () {
    options.controlFlowFlattening = optFlatten.checked;
    if (!options.controlFlowDepth) options.controlFlowDepth = 1;
  });
  optDeadcode.addEventListener('change', function () {
    options.deadCodeInjection = optDeadcode.checked;
    if (!options.deadCodeIntensity) options.deadCodeIntensity = 1;
  });
  optCompact.addEventListener('change', function () { options.compact = optCompact.checked; });

  setLevel(currentLevel);

  // --------------------------------------------------------------------
  // Mobile input/output switch
  // --------------------------------------------------------------------
  var panelInput = document.getElementById('panel-input');
  var panelOutput = document.getElementById('panel-output');
  var btnMobileInput = document.getElementById('btn-mobile-input');
  var btnMobileOutput = document.getElementById('btn-mobile-output');

  function showMobilePane(which) {
    panelInput.classList.toggle('mobile-active', which === 'input');
    panelOutput.classList.toggle('mobile-active', which === 'output');
    btnMobileInput.classList.toggle('btn-primary', which === 'input');
    btnMobileOutput.classList.toggle('btn-primary', which === 'output');
    inputEditor.refresh();
    outputEditor.refresh();
  }
  btnMobileInput.addEventListener('click', function () { showMobilePane('input'); });
  btnMobileOutput.addEventListener('click', function () { showMobilePane('output'); });
  showMobilePane('input');

  // --------------------------------------------------------------------
  // Upload / sample / clear
  // --------------------------------------------------------------------
  var fileInput = document.getElementById('file-upload');
  var inputTitle = document.getElementById('input-title');
  var currentFilename = null;

  document.getElementById('btn-upload').addEventListener('click', function () {
    fileInput.click();
  });

  fileInput.addEventListener('change', function () {
    var file = fileInput.files && fileInput.files[0];
    if (!file) return;
    if (!file.name.endsWith('.js')) {
      toast('Please upload a .js file.', 'error');
      fileInput.value = '';
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      inputEditor.setValue(String(reader.result || ''));
      currentFilename = file.name;
      inputTitle.textContent = 'Input — ' + file.name;
      toast('Loaded ' + file.name);
    };
    reader.onerror = function () { toast('Could not read that file.', 'error'); };
    reader.readAsText(file);
    fileInput.value = '';
  });

  var SAMPLE = [
    "function greet(name) {",
    "  const message = `Hello, ${name}!`;",
    "  console.log(message);",
    "  return message;",
    "}",
    "",
    "greet('world');",
    "",
  ].join('\n');

  document.getElementById('btn-sample').addEventListener('click', function () {
    inputEditor.setValue(SAMPLE);
    currentFilename = null;
    inputTitle.textContent = 'Input';
  });

  document.getElementById('btn-clear-input').addEventListener('click', function () {
    inputEditor.setValue('');
    currentFilename = null;
    inputTitle.textContent = 'Input';
  });

  // --------------------------------------------------------------------
  // Obfuscate / copy / download / clear output / reset
  // --------------------------------------------------------------------
  var btnObfuscate = document.getElementById('btn-obfuscate');
  var btnCopy = document.getElementById('btn-copy');
  var btnDownload = document.getElementById('btn-download');
  var btnClearOutput = document.getElementById('btn-clear-output');
  var sizeChip = document.getElementById('size-chip');
  var logBackdrop = document.getElementById('log-backdrop');
  var logConsole = document.getElementById('log-console');
  var logStatus = document.getElementById('log-status');
  var logProgress = document.getElementById('log-progress-bar');

  function typeLog(message, delay) {
    return new Promise(function (resolve) {
      var line = document.createElement('div');
      line.className = 'log-line';
      logConsole.appendChild(line);
      var i = 0;
      var timer = setInterval(function () {
        line.textContent = message.slice(0, ++i);
        logConsole.scrollTop = logConsole.scrollHeight;
        if (i >= message.length) { clearInterval(timer); setTimeout(resolve, delay || 80); }
      }, 12);
    });
  }

  async function runLog(source) {
    document.body.classList.add('log-open');
    logBackdrop.hidden = false;
    logConsole.textContent = '';
    logProgress.style.width = '8%';
    logStatus.textContent = 'Running';
    await typeLog('Reading ' + source.length + ' characters');
    logProgress.style.width = '24%';
    await typeLog('Parsing JavaScript syntax tree');
    logProgress.style.width = '42%';
    await typeLog('Renaming identifiers and protecting strings');
    logProgress.style.width = '64%';
    await typeLog('Injecting selected transformations');
    logProgress.style.width = '82%';
  }

  function finishLog(success) {
    logStatus.textContent = success ? 'Complete' : 'Failed';
    logStatus.style.color = success ? 'var(--success)' : 'var(--error)';
    logProgress.style.width = success ? '100%' : '0%';
    setTimeout(function () { logBackdrop.hidden = true; document.body.classList.remove('log-open'); }, 650);
  }

  function setProcessing(isProcessing) {
    btnObfuscate.disabled = isProcessing;
    btnObfuscate.textContent = isProcessing ? 'Obfuscating…' : 'Obfuscate';
  }

  function handleObfuscate() {
    var source = inputEditor.getValue();
    if (!source.trim()) {
      toast('Paste or upload some JavaScript first.', 'error');
      return;
    }
    setProcessing(true);
    outputEmptyText = 'Processing…';
    outputEditor.setValue('');
    sizeChip.style.display = 'none';

    // Yield to the event loop so the "Obfuscating…" state actually paints
    // before the (synchronous, potentially heavy) transform runs.
    runLog(source).then(function () { setTimeout(function () {
      try {
        var result = Engine.obfuscate(source, options);
        outputEditor.setValue(result.code);
        var reduction = result.originalSize > 0
          ? Math.round(((result.outputSize - result.originalSize) / result.originalSize) * 100)
          : null;
        sizeChip.textContent = result.originalSize + 'B \u2192 ' + result.outputSize + 'B' +
          (reduction !== null ? ' (' + (reduction > 0 ? '+' : '') + reduction + '%)' : '');
        sizeChip.style.display = '';
        btnCopy.disabled = false;
        btnDownload.disabled = false;
        btnClearOutput.disabled = false;
        toast('Obfuscation complete.');
        typeLog('Generated protected output successfully');
        finishLog(true);
        if (settings.autoCopy && navigator.clipboard) {
          navigator.clipboard.writeText(result.code).then(function () {
            toast('Output copied to clipboard.');
          });
        }
        showMobilePane('output');
      } catch (err) {
        var message = (err && err.name === 'ObfuscationError') ? err.message : 'Something went wrong while obfuscating.';
        toast(message, 'error');
        typeLog(message);
        finishLog(false);
      } finally {
        outputEmptyText = 'Obfuscated code will appear here';
        toggleEmptyState(outputEditor, 'output-editor-wrap', outputEmptyText);
        setProcessing(false);
      }
    }, 20); });
  }

  btnObfuscate.addEventListener('click', handleObfuscate);

  btnCopy.addEventListener('click', function () {
    var code = outputEditor.getValue();
    if (!code) return;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(code).then(function () { toast('Copied to clipboard.'); });
    } else {
      toast('Clipboard not available in this browser.', 'error');
    }
  });

  btnDownload.addEventListener('click', function () {
    var code = outputEditor.getValue();
    if (!code) return;
    var blob = new Blob([code], { type: 'text/javascript' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = settings.defaultFilename || 'obfuscated.js';
    a.click();
    URL.revokeObjectURL(url);
    toast('Download started.');
  });

  btnClearOutput.addEventListener('click', function () {
    outputEditor.setValue('');
    sizeChip.style.display = 'none';
    btnCopy.disabled = true;
    btnDownload.disabled = true;
    btnClearOutput.disabled = true;
    toggleEmptyState(outputEditor, 'output-editor-wrap', 'Obfuscated code will appear here');
  });

  document.getElementById('btn-reset').addEventListener('click', function () {
    inputEditor.setValue('');
    outputEditor.setValue('');
    currentFilename = null;
    inputTitle.textContent = 'Input';
    sizeChip.style.display = 'none';
    btnCopy.disabled = true;
    btnDownload.disabled = true;
    btnClearOutput.disabled = true;
  });

  // --------------------------------------------------------------------
  // Settings page
  // --------------------------------------------------------------------
  var setDefaultLevel = document.getElementById('set-default-level');
  var setFontSize = document.getElementById('set-fontsize');
  var setFontSizeLabel = document.getElementById('set-fontsize-label');
  var setFilename = document.getElementById('set-filename');
  var setAutoCopy = document.getElementById('set-autocopy');

  function reflectSettingsToUI() {
    setDefaultLevel.value = settings.defaultLevel;
    setFontSize.value = settings.fontSize;
    setFontSizeLabel.textContent = settings.fontSize + 'px';
    setFilename.value = settings.defaultFilename;
    setAutoCopy.checked = settings.autoCopy;
    applyFontSize(settings.fontSize);
  }

  setDefaultLevel.addEventListener('change', function () {
    settings.defaultLevel = setDefaultLevel.value;
    saveSettings(settings);
  });
  setFontSize.addEventListener('input', function () {
    settings.fontSize = Number(setFontSize.value);
    setFontSizeLabel.textContent = settings.fontSize + 'px';
    applyFontSize(settings.fontSize);
    saveSettings(settings);
  });
  setFilename.addEventListener('input', function () {
    settings.defaultFilename = setFilename.value || 'obfuscated.js';
    saveSettings(settings);
  });
  setAutoCopy.addEventListener('change', function () {
    settings.autoCopy = setAutoCopy.checked;
    saveSettings(settings);
  });
  document.getElementById('btn-reset-settings').addEventListener('click', function () {
    settings = Object.assign({}, DEFAULT_SETTINGS);
    saveSettings(settings);
    reflectSettingsToUI();
    toast('Settings reset to defaults.');
  });

  reflectSettingsToUI();
})();

