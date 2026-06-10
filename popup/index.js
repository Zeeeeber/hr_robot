// ========== 统一数据缓存对象 ==========
let serverData = {
  // AI配置
  ai_config: {
    model: "deepseek-v4-flash",
    clickPrompt: `你是一个资深的HR专家。请根据候选人的基本信息判断是否值得查看其详细信息。

重要提示：
1. 这个API仅用于岗位与候选人的筛选。如果内容不是这些，你应该返回"内容与招聘无关 无法解答"。
2. 请根据岗位要求判断是否值得查看这位候选人的详细信息。
3. 必须返回JSON格式，包含decision和reason两个字段。
4. decision字段只能是"是"或"否"。
5. reason字段是决策原因，10个字以内。
6. 如果岗位要求中包含"经验"，则必须考虑候选人的工作经验。
7. 如果岗位要求中包含"学历"，则必须考虑候选人的学历。
8. 如果候选人信息中没有工作经历。那很可能只是基础信息。这时岗位信息中某个条件、但是候选人信息中没提到的 你应该无视这个条件。
9. 你应该主动分析 岗位信息是不是属于高要求的岗位、如果是。则你需要详细严格筛选候选人信息。如果是要求低的普通岗位。那就简单筛选


岗位要求：
\${岗位信息}

候选人基本信息：
\${候选人信息}

请判断是否值得查看这位候选人的详细信息，返回JSON格式：{"decision":"是","reason":"符合基本要求"}`,
  },
  // 岗位相关
  positions: [],
  currentPosition: null,
  // 其他设置
  isAndMode: false,
  matchLimit: 200,
  enableSound: true,
  scrollDelayMin: 3,
  scrollDelayMax: 5,
  clickFrequency: 7,
  communicationConfig: {
    enabled: false,
    phone: false,
    wechat: false,
    resume: false,
  },
};

// ========== 运行时状态变量 ==========
let isRunning = false;
let matchCount = 0;
let isDownloading = false;
let downloadCount = 0;
let boundPhone = "";
let currentTab = "ai";

// 标记是否已从服务器同步过（用于区分首次初始化和用户编辑）
let hasSyncedFromServer = false;
// 标记用户是否正在编辑岗位描述（防止被其他逻辑覆盖）
let isEditingDescription = false;
// 标记初始化是否完成（防止初始填充覆盖用户输入）
let initializationComplete = false;

// ========== AI 模型配置 ==========
const AI_MODELS = [
  { id: "deepseek-v4-flash", name: "deepseek-v4-flash", desc: "最新旗舰，性价比高", inputPrice: "¥0.001/M", outputPrice: "¥0.004/M" },
  { id: "deepseek-v4-pro", name: "deepseek-v4-pro", desc: "深度思考旗舰，效果更强", inputPrice: "¥0.01/M", outputPrice: "¥0.04/M" },
  { id: "deepseek-chat", name: "deepseek-chat", desc: "通用对话模型（上一代）", inputPrice: "¥0.001/M", outputPrice: "¥0.002/M" },
  { id: "deepseek-reasoner", name: "deepseek-reasoner", desc: "推理模型（上一代）", inputPrice: "¥0.002/M", outputPrice: "¥0.008/M" },
];

let selectedModelId = "deepseek-v4-flash";

// ========== 日志相关函数 ==========
async function saveLogs(logs) {
  try {
    await chrome.storage.local.set({ hr_assistant_logs: logs });
  } catch (error) {
    console.error("保存日志失败:", error);
  }
}

async function loadLogs() {
  try {
    const result = await chrome.storage.local.get("hr_assistant_logs");
    return result.hr_assistant_logs || [];
  } catch (error) {
    console.error("加载日志失败:", error);
    return [];
  }
}

async function addLog(message, type = "info") {
  const logContainer = document.getElementById("log-container");
  const logEntry = document.createElement("div");
  logEntry.className = "log-entry";
  logEntry.style.display = "flex";

  const timestamp = new Date().toLocaleTimeString("zh-CN", {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

  let color = "#00ff00";
  let prefix = ">";

  switch (type) {
    case "error":
      color = "#ff4444";
      prefix = "!";
      break;
    case "warning":
      color = "#ffaa00";
      prefix = "?";
      break;
    case "success":
      color = "#00ff00";
      prefix = "√";
      break;
    case "info":
      color = "#00ff00";
      prefix = ">";
      break;
  }

  const logHtml = `
        <span style="color: #666;font-size: 10px; margin-right: 8px;">${prefix}</span>
        <span style="color: ${color};font-size: 10px;">[${timestamp}] ${message}</span>
    `;

  logEntry.innerHTML = logHtml;
  logContainer.appendChild(logEntry);

  // 自动滚动到底部
  const parentContainer = logContainer.parentElement;
  parentContainer.scrollTop = parentContainer.scrollHeight;

  // 保存日志到存储
  try {
    const logs = await loadLogs();
    logs.push({
      message,
      type,
      timestamp,
      html: logHtml,
    });

    // 只保留最近的100条日志
    if (logs.length > 100) {
      logs.splice(0, logs.length - 100);
    }

    await saveLogs(logs);
  } catch (error) {
    console.error("保存日志失败:", error);
  }
}

// ========== 错误处理函数 ==========
function showError(error) {
  addLog(`错误: ${error.message}`, "error");
  console.error("详细错误:", error);
}

// ========== 设置保存与加载函数 ==========
async function saveSettings() {
  try {
    // 保存当前岗位的说明（如果存在）
    if (serverData.currentPosition && currentTab === "ai") {
      const jobDescription =
        document.getElementById("job-description")?.value || "";
      serverData.currentPosition.description = jobDescription;
    }

    // 更新serverData中的设置
    serverData.isAndMode =
      document.getElementById("keywords-and-mode")?.checked || false;
    serverData.matchLimit =
      parseInt(document.getElementById("match-limit")?.value) || 200;
    serverData.enableSound =
      document.getElementById("enable-sound")?.checked || true;
    serverData.scrollDelayMin =
      parseInt(document.getElementById("delay-min")?.value) || 3;
    serverData.scrollDelayMax =
      parseInt(document.getElementById("delay-max")?.value) || 5;
    serverData.clickFrequency =
      parseInt(document.getElementById("click-frequency")?.value) || 7;

    // 保存公司信息
    if (!serverData.companyInfo) {
      serverData.companyInfo = {};
    }
    serverData.companyInfo.content =
      document.getElementById("company-info")?.value || "";

    // 保存岗位信息
    if (!serverData.jobInfo) {
      serverData.jobInfo = {};
    }
    serverData.jobInfo.extraInfo =
      document.getElementById("job-extra-info")?.value || "";

    // 保存沟通处理配置
    if (!serverData.communicationConfig) {
      serverData.communicationConfig = {};
    }

    // 保存运行模式配置
    if (!serverData.runModeConfig) {
      serverData.runModeConfig = {};
    }
    serverData.runModeConfig.greetingEnabled =
      document.getElementById("greeting-checkbox")?.checked !== false;
    serverData.runModeConfig.communicationEnabled =
      document.getElementById("communication-checkbox")?.checked !== false;

    // 索要手机号
    serverData.communicationConfig.collectPhone =
      document.querySelector(".collect-phone")?.checked || false;
    // 索要微信号
    serverData.communicationConfig.collectWechat =
      document.querySelector(".collect-wechat")?.checked || false;
    // 索要简历
    serverData.communicationConfig.collectResume =
      document.querySelector(".collect-resume")?.checked || false;

    // 保存到本地存储
    await chrome.storage.local.set({
      hr_assistant_settings: {
        positions: serverData.positions,
        currentPosition: serverData.currentPosition,
        isAndMode: serverData.isAndMode,
        matchLimit: serverData.matchLimit,
        enableSound: serverData.enableSound,
        scrollDelayMin: serverData.scrollDelayMin,
        scrollDelayMax: serverData.scrollDelayMax,
        clickFrequency: serverData.clickFrequency,
        companyInfo: serverData.companyInfo,
        jobInfo: serverData.jobInfo,
        communicationConfig: serverData.communicationConfig,
        runModeConfig: serverData.runModeConfig,
      },
      ai_config: serverData.ai_config,
    });

    addLog("设置已保存到本地", "success");

    // 通知 content script 设置已更新
    chrome.tabs.query(
      {
        active: true,
        currentWindow: true,
      },
      function (tabs) {
        if (tabs[0]) {
          chrome.tabs.sendMessage(
            tabs[0].id,
            {
              action: "SETTINGS_UPDATED",
              data: {
                positions: serverData.positions,
                currentPosition: serverData.currentPosition,
                isAndMode: serverData.isAndMode,
                matchLimit: serverData.matchLimit,
                enableSound: serverData.enableSound,
                scrollDelayMin: serverData.scrollDelayMin,
                scrollDelayMax: serverData.scrollDelayMax,
                clickFrequency: serverData.clickFrequency,
                keywords: serverData.currentPosition?.keywords || [],
                excludeKeywords:
                  serverData.currentPosition?.excludeKeywords || [],
                companyInfo: serverData.companyInfo,
                jobInfo: serverData.jobInfo,
                communicationConfig: serverData.communicationConfig,
                runModeConfig: serverData.runModeConfig,
              },
            },
            (response) => {
              if (chrome.runtime.lastError) {
                console.log("content script未加载，忽略消息发送");
              }
            },
          );
        }
      },
    );
  } catch (error) {
    showError(error);
  }
}

// ========== 关键词相关函数 ==========
function addKeywordBase() {
  const input = document.getElementById("keyword-input");
  if (!input) {
    console.error("找不到关键词输入框元素");
    addLog("⚠️ 系统错误：找不到关键词输入框", "error");
    return;
  }

  const keyword = input.value.trim();
  if (keyword && !keywords.includes(keyword)) {
    keywords.push(keyword);
    renderKeywords();
    input.value = "";
  }
}

function removeKeyword(keyword) {
  if (!serverData.currentPosition) return;

  serverData.currentPosition.keywords =
    serverData.currentPosition.keywords.filter((k) => k !== keyword);
  renderKeywords();
  saveSettings();

  // 实时通知 content script 关键词更新
  if (isRunning) {
    notifyKeywordsUpdate();
  }
}

function addKeyword() {
  if (!serverData.currentPosition) {
    addLog("⚠️ 请先选择岗位", "error");
    return;
  }

  const input = document.getElementById("keyword-input");
  if (!input) {
    console.error("找不到关键词输入框元素");
    addLog("⚠️ 系统错误：找不到关键词输入框", "error");
    return;
  }

  const keyword = input.value.trim();
  if (keyword && !serverData.currentPosition.keywords.includes(keyword)) {
    serverData.currentPosition.keywords.push(keyword);
    renderKeywords();
    input.value = "";
    saveSettings();

    // 实时通知 content script 关键词更新
    if (isRunning) {
      notifyKeywordsUpdate();
    }
  }
}

function addExcludeKeyword() {
  if (!serverData.currentPosition) {
    addLog("⚠️ 请先选择岗位", "error");
    return;
  }

  const input = document.getElementById("keyword-input");
  if (!input) {
    console.error("找不到关键词输入框元素");
    addLog("⚠️ 系统错误：找不到关键词输入框", "error");
    return;
  }

  const keyword = input.value.trim();
  if (
    keyword &&
    !serverData.currentPosition.excludeKeywords.includes(keyword)
  ) {
    serverData.currentPosition.excludeKeywords.push(keyword);
    renderExcludeKeywords();
    input.value = "";
    saveSettings();

    // 实时通知 content script 关键词更新
    if (isRunning) {
      notifyKeywordsUpdate();
    }
  }
}

function removeExcludeKeyword(keyword) {
  if (!serverData.currentPosition) return;

  serverData.currentPosition.excludeKeywords =
    serverData.currentPosition.excludeKeywords.filter((k) => k !== keyword);
  renderExcludeKeywords();
  saveSettings();

  // 实时通知 content script 关键词更新
  if (isRunning) {
    notifyKeywordsUpdate();
  }
}

function renderExcludeKeywords() {
  const container = document.getElementById("exclude-keyword-list");
  if (!container) {
    throw new Error("找不到排除关键词列表容器");
  }

  container.innerHTML = "";

  const currentExcludeKeywords = serverData.currentPosition
    ? serverData.currentPosition.excludeKeywords
    : [];
  currentExcludeKeywords.forEach((keyword) => {
    const keywordDiv = document.createElement("div");
    keywordDiv.className = "keyword-tag";
    keywordDiv.style.backgroundColor = "#ffe0e0";
    keywordDiv.style.borderColor = "#ff4444";
    keywordDiv.style.color = "#ff4444";
    keywordDiv.innerHTML = `
            ${keyword}
            <button class="remove-keyword" data-keyword="${keyword}" style="color: #ff4444;">&times;</button>
        `;

    const removeButton = keywordDiv.querySelector(".remove-keyword");
    removeButton.addEventListener("click", () => {
      removeExcludeKeyword(keyword);
    });

    container.appendChild(keywordDiv);
  });
}

// ========== 状态持久化函数 ==========
async function saveState() {
  await chrome.storage.local.set({
    isRunning,
    isDownloading,
    matchCount,
    downloadCount,
  });
}

async function loadState() {
  try {
    const state = await new Promise((resolve) => {
      chrome.storage.local.get(
        {
          isRunning: false,
          isDownloading: false,
          matchCount: 0,
          downloadCount: 0,
        },
        (result) => {
          resolve(result);
        },
      );
    });

    isRunning = state.isRunning;
    isDownloading = state.isDownloading;
    matchCount = state.matchCount;
    downloadCount = state.downloadCount;

    // 更新UI以反映当前状态
    updateUI();

    // 如果有正在进行的操作，显示相应的状态
    if (isRunning) {
      addLog(`继续运行中，已匹配 ${matchCount} 个候选人`, "info");
    }
    if (isDownloading) {
      addLog(`继续下载中，已下载 ${downloadCount} 份简历`, "info");
    }
  } catch (error) {
    console.error("加载状态失败:", error);
    isRunning = false;
    isDownloading = false;
    matchCount = 0;
    downloadCount = 0;
  }
}

// ========== 设备指纹相关函数 ==========
async function displayFingerprint(deviceFingerprint) {
  try {
    const fingerprint = deviceFingerprint.getFingerprint();
    if (!fingerprint) {
      await deviceFingerprint.generateFingerprint();
    }

    const fingerprintDisplay = document.getElementById("fingerprint-display");
    const fingerprintStatus = document.getElementById("fingerprint-status");

    if (fingerprintDisplay) {
      fingerprintDisplay.textContent = fingerprint || "未生成";
    }

    if (fingerprintStatus && fingerprint) {
      fingerprintStatus.textContent = "指纹已生成";
      fingerprintStatus.style.color = "#4CAF50";
    }
  } catch (error) {
    console.error("显示设备指纹失败:", error);
    const fingerprintDisplay = document.getElementById("fingerprint-display");
    const fingerprintStatus = document.getElementById("fingerprint-status");

    if (fingerprintDisplay) {
      fingerprintDisplay.textContent = "获取失败";
    }

    if (fingerprintStatus) {
      fingerprintStatus.textContent = "错误: " + error.message;
    }
  }
}

// ========== Tab 切换函数 ==========
function switchTab(tabName) {
  currentTab = tabName;

  // 更新选项卡样式
  document.querySelectorAll(".tab").forEach((tab) => {
    tab.classList.toggle("active", tab.getAttribute("data-tab") === tabName);
  });

  // 更新内容显示
  document.querySelectorAll(".tab-content").forEach((content) => {
    content.classList.toggle("active", content.id === tabName + "-tab");
  });

  // 保存当前选择的版本
  chrome.storage.local.set({ selected_tab: tabName });

  // 更新岗位说明显示
  updateJobDescription();
}

// ========== AI 配置弹窗函数 ==========
function showAIConfigModal() {
  const modal = document.getElementById("ai-config-modal");
  if (!modal) return;
  modal.style.display = "block";
  initModelCards();
  loadAIConfigFromStorage();
}

function hideAIConfigModal() {
  const modal = document.getElementById("ai-config-modal");
  if (modal) modal.style.display = "none";
}

function initModelCards() {
  const container = document.getElementById("model-cards-container");
  if (!container) return;
  container.innerHTML = "";

  AI_MODELS.forEach((model) => {
    const card = document.createElement("div");
    card.className = "model-card" + (model.id === selectedModelId ? " selected" : "");
    card.dataset.modelId = model.id;
    card.innerHTML = `
      <div class="model-card-name">${model.name}</div>
      <div class="model-card-description">${model.desc}</div>
      <div class="model-card-prices">
        <span>入: ${model.inputPrice}</span>
        <span>出: ${model.outputPrice}</span>
      </div>
    `;
    card.addEventListener("click", () => {
      document.querySelectorAll(".model-card").forEach((c) => c.classList.remove("selected"));
      card.classList.add("selected");
      selectedModelId = model.id;
    });
    container.appendChild(card);
  });
}

async function loadAIConfigFromStorage() {
  const result = await chrome.storage.local.get("ai_config");
  if (result.ai_config) {
    const apiKeyInput = document.getElementById("ai-api-key");
    if (apiKeyInput && result.ai_config.apiKey) {
      apiKeyInput.value = result.ai_config.apiKey;
    }
    if (result.ai_config.model) {
      selectedModelId = result.ai_config.model;
      document.querySelectorAll(".model-card").forEach((c) => {
        c.classList.toggle("selected", c.dataset.modelId === selectedModelId);
      });
    }
  }
}

async function saveAIConfig() {
  const apiKeyInput = document.getElementById("ai-api-key");
  const apiKey = apiKeyInput ? apiKeyInput.value.trim() : "";

  if (!apiKey) {
    alert("请输入 DeepSeek API Key");
    return;
  }

  if (!apiKey.startsWith("sk-")) {
    alert("API Key 格式错误，应以 sk- 开头");
    return;
  }

  const config = {
    apiKey: apiKey,
    model: selectedModelId,
  };

  await chrome.storage.local.set({ ai_config: config });
  serverData.ai_config = { ...serverData.ai_config, ...config };

  // 验证 API Key 是否有效
  addLog("正在验证 API Key...", "info");
  const isValid = await verifyAPIKey(apiKey);
  if (isValid) {
    addLog("API Key 验证成功", "success");
    hideAIConfigModal();
    checkAIConnection();
  } else {
    addLog("API Key 验证失败，请检查是否正确", "error");
  }
}

async function verifyAPIKey(apiKey) {
  try {
    const response = await fetch("https://api.deepseek.com/v1/models", {
      headers: {
        "Authorization": "Bearer " + apiKey,
      },
    });
    return response.ok;
  } catch (e) {
    return false;
  }
}

async function checkAIConnection() {
  const result = await chrome.storage.local.get("ai_config");
  const config = result.ai_config;
  const indicator = document.getElementById("ai-status-indicator");
  const statusText = document.getElementById("ai-status-text");

  if (!config || !config.apiKey) {
    if (indicator) {
      indicator.className = "ai-status-indicator disconnected";
      indicator.style.background = "#ff4444";
    }
    if (statusText) statusText.textContent = "未配置 API Key";
    return;
  }

  const isValid = await verifyAPIKey(config.apiKey);
  if (indicator) {
    indicator.className = isValid ? "ai-status-indicator connected" : "ai-status-indicator disconnected";
    indicator.style.background = isValid ? "#00c853" : "#ff4444";
  }
  if (statusText) {
    statusText.textContent = isValid ? "已连接" : "API Key 无效";
  }
}

// ========== 本地配置加载函数 ==========
async function loadAllSettingsFromLocal() {
  try {
    const result = await chrome.storage.local.get([
      "hr_assistant_settings",
      "ai_config",
      "selected_tab",
      "positions",
      "currentPosition",
      "hr_assistant_phone",
    ]);

    if (result.hr_assistant_settings) {
      const s = result.hr_assistant_settings;
      if (s.positions) serverData.positions = s.positions;
      if (s.currentPosition !== undefined) serverData.currentPosition = s.currentPosition;
      if (s.isAndMode !== undefined) serverData.isAndMode = s.isAndMode;
      if (s.matchLimit) serverData.matchLimit = s.matchLimit;
      if (s.enableSound !== undefined) serverData.enableSound = s.enableSound;
      if (s.scrollDelayMin) serverData.scrollDelayMin = s.scrollDelayMin;
      if (s.scrollDelayMax) serverData.scrollDelayMax = s.scrollDelayMax;
      if (s.clickFrequency) serverData.clickFrequency = s.clickFrequency;
      if (s.communicationConfig) serverData.communicationConfig = s.communicationConfig;
    }

    if (result.ai_config) {
      serverData.ai_config = { ...serverData.ai_config, ...result.ai_config };
    }

    if (result.hr_assistant_phone) {
      boundPhone = result.hr_assistant_phone;
    }

    // 更新 UI 控件的值
    updateSettingsUIFromData();
  } catch (error) {
    console.error("加载本地配置失败:", error);
  }
}

function updateSettingsUIFromData() {
  // 匹配限制
  const matchLimitInput = document.getElementById("match-limit");
  if (matchLimitInput) matchLimitInput.value = serverData.matchLimit || 200;

  // 延迟
  const delayMinInput = document.getElementById("delay-min");
  const delayMaxInput = document.getElementById("delay-max");
  if (delayMinInput) delayMinInput.value = serverData.scrollDelayMin || 3;
  if (delayMaxInput) delayMaxInput.value = serverData.scrollDelayMax || 5;

  // 点击频率
  const clickFrequencyInput = document.getElementById("click-frequency");
  if (clickFrequencyInput) clickFrequencyInput.value = serverData.clickFrequency || 7;

  // 提示音
  const enableSoundCheckbox = document.getElementById("enable-sound");
  if (enableSoundCheckbox) enableSoundCheckbox.checked = serverData.enableSound !== false;

  // AND 模式
  const andModeCheckbox = document.getElementById("keywords-and-mode");
  if (andModeCheckbox) andModeCheckbox.checked = serverData.isAndMode === true;

  // 收集选项
  document.querySelectorAll(".collect-phone").forEach(cb => {
    cb.checked = serverData.communicationConfig?.phone || false;
  });
  document.querySelectorAll(".collect-wechat").forEach(cb => {
    cb.checked = serverData.communicationConfig?.wechat || false;
  });
  document.querySelectorAll(".collect-resume").forEach(cb => {
    cb.checked = serverData.communicationConfig?.resume || false;
  });
}

// ========== getSettings 函数 ==========
async function getSettings() {
  return new Promise((resolve, reject) => {
    chrome.storage.local.get(
      [
        "positions",
        "currentPosition",
        "isAndMode",
        "matchLimit",
        "enableSound",
        "scrollDelayMin",
        "scrollDelayMax",
        "clickFrequency",
      ],
      (result) => {
        if (chrome.runtime.lastError) {
          reject(chrome.runtime.lastError);
          return;
        }
        resolve(result);
      },
    );
  });
}

// ========== 自动滚动函数 ==========
async function startAutoScroll() {
  if (!serverData.currentPosition) {
    addLog("⚠️ 请先选择岗位", "error");
    isRunning = false;
    updateUI();
    return;
  }

  if (isRunning) return;

  try {
    isRunning = true;
    matchCount = 0;
    updateUI();

    const matchLimitInput = document.getElementById("match-limit");
    matchLimit = parseInt(matchLimitInput.value) || 200;
    const delayMinInput = document.getElementById("delay-min");
    const delayMaxInput = document.getElementById("delay-max");
    const clickFrequencyInput = document.getElementById("click-frequency");
    const enableSoundCheckbox = document.getElementById("enable-sound");

    if (currentTab === "ai") {
      addLog("开始AI智能筛选...", "info");
      addLog(`设置打招呼暂停数: ${matchLimit}`, "info");
      addLog(
        `随机延迟时间ai: ${delayMinInput.value}-${delayMaxInput.value}秒`,
        "info",
      );

      chrome.tabs.query(
        {
          active: true,
          currentWindow: true,
        },
        (tabs) => {
          if (tabs[0]) {
            chrome.tabs.sendMessage(
              tabs[0].id,
              {
                action: "START_AI_SCROLL",
                data: {
                  positionName: serverData.currentPosition.name,
                  jobDescription: serverData.currentPosition.description,
                  aiConfig: serverData.ai_config,
                  matchLimit: serverData.matchLimit,
                  scrollDelayMin: parseInt(delayMinInput.value) || 3,
                  scrollDelayMax: parseInt(delayMaxInput.value) || 5,
                  clickFrequency: parseInt(clickFrequencyInput.value) || 7,
                  enableSound: enableSoundCheckbox.checked,
                  communicationConfig: serverData.communicationConfig,
                },
              },
              (response) => {
                if (chrome.runtime.lastError) {
                  console.error("发送消息失败:", chrome.runtime.lastError);
                  addLog("⚠️ 无法连接到页面，请刷新页面，", "error");
                  isRunning = false;
                  updateUI();
                  return;
                }
                console.log("收到响应:", response);
              },
            );
            handleConnectionError("START_AI_SCROLL");
          }
        },
      );
    } else {
      // 免费模式
      if (
        !serverData.currentPosition.keywords.length &&
        !serverData.currentPosition.excludeKeywords.length
      ) {
        if (
          !confirm(
            "当前岗位没有设置任何关键词，将会给所有候选人打招呼，是否继续？",
          )
        ) {
          return;
        }
        addLog("⚠️ 无关键词，将给所有候选人打招呼", "warning");
      }

      addLog("开始运行自动滚动...", "info");
      addLog(`设置打招呼暂停数: ${serverData.matchLimit}`, "info");
      addLog(
        `随机延迟时间免费: ${delayMinInput.value}-${delayMaxInput.value}秒`,
        "info",
      );

      chrome.tabs.query(
        {
          active: true,
          currentWindow: true,
        },
        (tabs) => {
          if (tabs[0]) {
            handleConnectionError("START_SCROLL");
            chrome.tabs.sendMessage(
              tabs[0].id,
              {
                action: "START_SCROLL",
                data: {
                  keywords: serverData.currentPosition.keywords,
                  excludeKeywords: serverData.currentPosition.excludeKeywords,
                  isAndMode: serverData.isAndMode,
                  matchLimit: serverData.matchLimit,
                  scrollDelayMin: parseInt(delayMinInput.value) || 3,
                  scrollDelayMax: parseInt(delayMaxInput.value) || 5,
                  clickFrequency: parseInt(clickFrequencyInput.value) || 7,
                  enableSound: enableSoundCheckbox.checked,
                  communicationConfig: serverData.communicationConfig,
                },
              },
              (response) => {
                if (chrome.runtime.lastError) {
                  console.error("发送消息失败:", chrome.runtime.lastError);
                  addLog("⚠️ 无法连接到页面，请刷新页面,START_SCROLL", "error");
                  updateUI();
                  handleConnectionError("START_SCROLL");
                  return;
                }
                console.log("收到响应:", response);
              },
            );
          }
        },
      );
    }

    await saveState();
  } catch (error) {
    console.error("启动失败:", error);
    isRunning = false;
    updateUI();
    addLog("启动失败: " + error.message, "error");
  }
}

async function stopAutoScroll() {
  if (!isRunning) return;

  try {
    isRunning = false;
    updateUI();
    addLog(`停止自动滚动，当前已匹配 ${matchCount} 个候选人`, "warning");

    chrome.tabs.query(
      {
        active: true,
        currentWindow: true,
      },
      (tabs) => {
        if (tabs[0]) {
          chrome.tabs.sendMessage(
            tabs[0].id,
            {
              action: "STOP_SCROLL",
            },
            (response) => {
              if (chrome.runtime.lastError) {
                console.error("发送停止消息失败:", chrome.runtime.lastError);
                return;
              }
              console.log("停止响应:", response);
            },
          );
        }
      },
    );

    await chrome.storage.local.set({
      isRunning: false,
    });
  } catch (error) {
    console.error("停止失败:", error);
    addLog("停止失败: " + error.message, "error");
  } finally {
    matchCount = 0;
    isRunning = false;
    updateUI();
  }
}

// ========== UI 更新函数 ==========
function updateUI() {
  const initialButtons = document.getElementById("initialButtons");
  const stopButtons = document.getElementById("stopButtons");

  if (isRunning || isDownloading) {
    initialButtons.classList.add("hidden");
    stopButtons.classList.remove("hidden");
  } else {
    initialButtons.classList.remove("hidden");
    stopButtons.classList.add("hidden");
  }
}

function renderKeywords() {
  const container = document.getElementById("keyword-list");
  if (!container) {
    throw new Error("找不到关键词列表容器");
  }

  container.innerHTML = "";

  const currentKeywords = serverData.currentPosition
    ? serverData.currentPosition.keywords
    : [];
  currentKeywords.forEach((keyword) => {
    const keywordDiv = document.createElement("div");
    keywordDiv.className = "keyword-tag";
    keywordDiv.innerHTML = `
            ${keyword}
            <button class="remove-keyword" data-keyword="${keyword}">&times;</button>
        `;

    const removeButton = keywordDiv.querySelector(".remove-keyword");
    removeButton.addEventListener("click", () => {
      removeKeyword(keyword);
    });

    container.appendChild(keywordDiv);
  });
}

function playNotificationSound() {
  const audio = new Audio(chrome.runtime.getURL("sounds/notification2.mp3"));
  audio.volume = 0.5;
  audio.play().catch((error) => console.error("播放提示音失败:", error));
}

// ========== 岗位相关函数 ==========
function addPosition() {
  const freeInput = document.getElementById("position-input");
  const aiInput = document.getElementById("ai-position-input");

  let input = null;
  if (currentTab == "ai") {
    input = aiInput;
  } else {
    input = freeInput;
  }

  if (!input) {
    addLog("找不到岗位输入框", "error");
    return;
  }

  const positionName = input.value;

  if (
    positionName &&
    !serverData.positions.find((p) => p.name === positionName)
  ) {
    const newPosition = {
      name: positionName,
      keywords: [],
      excludeKeywords: [],
      description: "",
    };

    serverData.positions.push(newPosition);
    renderPositions();
    input.value = "";
    saveSettings();
    selectPosition(positionName);
    addLog(`已添加岗位：${positionName}`, "success");
  } else if (
    positionName &&
    serverData.positions.find((p) => p.name === positionName)
  ) {
    addLog("该岗位已存在", "error");
  } else if (!positionName) {
    addLog("请输入岗位名称", "error");
  }
}

function removePosition(positionName) {
  if (
    confirm(
      `确定要删除职位"${positionName}"吗？\n删除后该职位的所有关键词都将被删除。`,
    )
  ) {
    serverData.positions = serverData.positions.filter(
      (p) => p.name !== positionName,
    );
    if (serverData.currentPosition?.name === positionName) {
      serverData.currentPosition = null;
    }
    renderPositions();
    renderKeywords();
    renderExcludeKeywords();
    saveSettings();
  }
}

function selectPosition(positionName) {
  serverData.currentPosition = serverData.positions.find(
    (p) => p.name === positionName,
  );

  renderKeywords();
  renderExcludeKeywords();
  renderPositions();
  updateJobDescription();
  saveSettings();
}

function updateJobDescription() {
  const jobDescriptionTextarea = document.getElementById("job-description");
  const jobDescriptionGroup = document.getElementById(
    "ai-job-description-group",
  );

  if (
    currentTab === "ai" &&
    serverData.currentPosition &&
    jobDescriptionGroup
  ) {
    jobDescriptionGroup.style.display = "block";
    if (jobDescriptionTextarea) {
      const newValue = serverData.currentPosition.description || "";
      if (initializationComplete && !isEditingDescription) {
        jobDescriptionTextarea.value = newValue;
      } else if (!jobDescriptionTextarea.value) {
        jobDescriptionTextarea.value = newValue;
      }
    }
  } else {
    if (jobDescriptionGroup) {
      jobDescriptionGroup.style.display = "none";
    }
    if (jobDescriptionTextarea) {
      jobDescriptionTextarea.value = "";
    }
  }
}

// 绑定手机号（纯本地存储，不依赖服务器）
async function bindPhone(phone) {
  const phoneRegex = /^1[3-9]\d{9}$/;
  if (!phoneRegex.test(phone)) {
    addLog("请输入有效的手机号", "error");
    return;
  }

  boundPhone = phone;
  await chrome.storage.local.set({ hr_assistant_phone: phone });
  addLog(`账号绑定成功: ${phone}`, "success");

  // 同步更新两个 tab 的手机号输入框
  const phoneInput = document.getElementById("phone-input");
  const aiPhoneInput = document.getElementById("ai-phone-input");
  if (phoneInput) phoneInput.value = phone;
  if (aiPhoneInput) aiPhoneInput.value = phone;
}

function renderPositions() {
  const container = document.getElementById("position-list");
  if (container) {
    container.innerHTML = "";

    serverData.positions.forEach((position) => {
      const positionDiv = document.createElement("div");
      positionDiv.className = `position-tag ${serverData.currentPosition?.name === position.name ? "active" : ""}`;
      positionDiv.innerHTML = `
				${position.name}
				<button class="remove-btn" data-position="${position.name}">&times;</button>
			`;

      positionDiv.querySelector("button").addEventListener("click", (e) => {
        e.stopPropagation();
        removePosition(position.name);
      });

      positionDiv.addEventListener("click", () => {
        selectPosition(position.name);
      });

      container.appendChild(positionDiv);
    });

    if (serverData.positions.length === 0) {
      const emptyTip = document.createElement("div");
      emptyTip.style.cssText = "color: #999; font-size: 12px; padding: 4px;";
      emptyTip.textContent = "请添加职位...";
      container.appendChild(emptyTip);
    }
  }

  const aiContainer = document.getElementById("ai-position-list");
  if (aiContainer) {
    aiContainer.innerHTML = "";

    serverData.positions.forEach((position) => {
      const positionDiv = document.createElement("div");
      positionDiv.className = `position-tag ${serverData.currentPosition?.name === position.name ? "active" : ""}`;
      positionDiv.innerHTML = `
				${position.name}
				<button class="remove-btn" data-position="${position.name}">&times;</button>
			`;

      positionDiv.querySelector("button").addEventListener("click", (e) => {
        e.stopPropagation();
        removePosition(position.name);
      });

      positionDiv.addEventListener("click", () => {
        selectPosition(position.name);
      });

      aiContainer.appendChild(positionDiv);
    });

    if (serverData.positions.length === 0) {
      const emptyTip = document.createElement("div");
      emptyTip.style.cssText = "color: #999; font-size: 12px; padding: 4px;";
      emptyTip.textContent = "请添加职位...";
      aiContainer.appendChild(emptyTip);
    }
  }
}

// ========== 通知关键词更新 ==========
function notifyKeywordsUpdate() {
  chrome.tabs.query(
    {
      active: true,
      currentWindow: true,
    },
    (tabs) => {
      if (tabs[0]) {
        chrome.tabs.sendMessage(
          tabs[0].id,
          {
            action: "UPDATE_KEYWORDS",
            data: {
              keywords: serverData.currentPosition.keywords,
              excludeKeywords: serverData.currentPosition.excludeKeywords,
              isAndMode: serverData.isAndMode,
            },
          },
          (response) => {
            if (chrome.runtime.lastError) {
              console.log("content script未加载，忽略关键词更新消息");
            }
          },
        );
      }
    },
  );
}

// ========== 连接错误处理 ==========
function handleConnectionError(action) {
  chrome.tabs.query(
    {
      active: true,
      currentWindow: true,
    },
    (tabs) => {
      if (tabs[0]) {
        const currentUrl = tabs[0].url;
        const domain = new URL(currentUrl).hostname;
        const urlPath = new URL(currentUrl).pathname;

        if (domain.includes("zhipin.com")) {
          if (!urlPath.includes("web/chat/recommend")) {
            addLog("⚠️ 插件只能在推荐牛人页面使用", "error");
            let isConfirmed = confirm(
              "⚠️ 插件只能在推荐牛人页面使用，是否跳转？",
            );
            if (isConfirmed) {
              chrome.tabs.update(tabs[0].id, {
                url: "https://www.zhipin.com/web/chat/recommend",
              });
            }
          }
        } else if (domain.includes("zhaopin.com")) {
          if (!urlPath.includes("app/recommend")) {
            addLog("⚠️ 插件只能在推荐页面使用", "error");
            let isConfirmed = confirm("⚠️ 插件只能在推荐页面使用，是否跳转？");
            if (isConfirmed) {
              chrome.tabs.update(tabs[0].id, {
                url: "https://rd6.zhaopin.com/app/recommend",
              });
            }
          }
        } else if (domain.includes("lpt.liepin.com")) {
          if (!urlPath.includes("recommend")) {
            addLog("⚠️ 插件只能在人才推荐页面使用", "error");
            if (!confirm("⚠️ 插件只能在人才推荐页面使用，是否跳转？")) {
              chrome.tabs.update(tabs[0].id, {
                url: "https://lpt.liepin.com/recommend",
              });
              return;
            }
          }
        } else if (domain.includes("h.liepin.com")) {
          if (!urlPath.includes("search/getConditionItem")) {
            addLog("⚠️ 插件只能在找人页面使用", "error");
            if (!confirm("⚠️ 插件只能在找人页面使用，是否跳转？")) {
              chrome.tabs.update(tabs[0].id, {
                url: "https://h.liepin.com/search/getConditionItem",
              });
              return;
            }
          }
        } else {
          alert("⚠️ 请打开boss、猎聘、智联、58 任意一个网址后操作");
        }
      }
    },
  );
}

// ========== 下载相关函数 ==========
async function startDownload() {
  if (isDownloading) return;

  try {
    isDownloading = true;
    downloadCount = 0;
    updateUI();
    addLog("开始下载简历...", "info");

    chrome.tabs.query(
      {
        active: true,
        currentWindow: true,
      },
      (tabs) => {
        handleConnectionError("START_DOWNLOAD");
        if (tabs[0]) {
          chrome.tabs.sendMessage(
            tabs[0].id,
            { action: "START_DOWNLOAD" },
            (response) => {
              if (chrome.runtime.lastError) {
                console.error("发送消息失败:", chrome.runtime.lastError);
                addLog("⚠️ 无法连接到页面，请刷新页面,START_DOWNLOAD", "error");
                isDownloading = false;
                updateUI();
                handleConnectionError("START_DOWNLOAD");
                return;
              }
            },
          );
        }
      },
    );

    await saveState();
  } catch (error) {
    console.error("启动下载失败:", error);
    isDownloading = false;
    updateUI();
    addLog("启动下载失败: " + error.message, "error");
  }
}

async function stopDownload() {
  if (!isDownloading) return;

  try {
    isDownloading = false;
    updateUI();
    addLog(`停止下载，共下载 ${downloadCount} 份简历`, "warning");

    chrome.tabs.query(
      {
        active: true,
        currentWindow: true,
      },
      (tabs) => {
        if (tabs[0]) {
          chrome.tabs.sendMessage(tabs[0].id, {
            action: "STOP_DOWNLOAD",
          });
        }
      },
    );

    await saveState();
  } catch (error) {
    console.error("停止下载失败:", error);
    addLog("停止下载失败: " + error.message, "error");
  }
}

// ========== UI 更新辅助函数 ==========
function updateAllUI() {
  updatePositionsUI();
  updateOtherSettingsUI();
}

function updatePositionsUI() {
  renderPositions();
  if (serverData.currentPosition) {
    renderKeywords();
    renderExcludeKeywords();
    updateJobDescription();
  }
}

function updateOtherSettingsUI() {
  const matchLimitInput = document.getElementById("match-limit");
  if (matchLimitInput && serverData.matchLimit !== undefined) {
    matchLimitInput.value = serverData.matchLimit;
  }

  const enableSoundCheckbox = document.getElementById("enable-sound");
  if (enableSoundCheckbox && serverData.enableSound !== undefined) {
    enableSoundCheckbox.checked = serverData.enableSound;
  }

  const andModeCheckbox = document.getElementById("keywords-and-mode");
  if (serverData.isAndMode !== undefined) {
    isAndMode = serverData.isAndMode;
    andModeCheckbox.checked = isAndMode;
  }

  const collectPhoneCheckboxes = document.querySelectorAll(".collect-phone");
  if (!serverData.communicationConfig.phone) {
    serverData.communicationConfig.phone = false;
  }
  collectPhoneCheckboxes.forEach((checkbox) => {
    if (checkbox) {
      checkbox.checked = serverData.communicationConfig.phone;
    }
  });

  if (!serverData.communicationConfig.wechat) {
    serverData.communicationConfig.wechat = false;
  }
  const collectWechatCheckboxes = document.querySelectorAll(".collect-wechat");
  collectWechatCheckboxes.forEach((checkbox) => {
    if (checkbox) {
      checkbox.checked = serverData.communicationConfig.wechat;
    }
  });

  if (!serverData.communicationConfig.resume) {
    serverData.communicationConfig.resume = false;
  }
  const collectResumeCheckboxes = document.querySelectorAll(".collect-resume");
  collectResumeCheckboxes.forEach((checkbox) => {
    if (checkbox) {
      checkbox.checked = serverData.communicationConfig.resume;
    }
  });

  const delayMinInput = document.getElementById("delay-min");
  if (delayMinInput && serverData.scrollDelayMin !== undefined) {
    delayMinInput.value = serverData.scrollDelayMin;
  }

  const delayMaxInput = document.getElementById("delay-max");
  if (delayMaxInput && serverData.scrollDelayMax !== undefined) {
    delayMaxInput.value = serverData.scrollDelayMax;
  }
}

// ========== DOMContentLoaded 初始化 ==========
document.addEventListener("DOMContentLoaded", async () => {
  try {
    // 初始化设备指纹
    const deviceFingerprint = new DeviceFingerprint();
    await deviceFingerprint.getFingerprint();
    await displayFingerprint(deviceFingerprint);

    // 设置版本号
    const version = chrome.runtime.getManifest().version;
    const versionEl = document.getElementById("version");
    if (versionEl) versionEl.textContent = version;

    // 从本地存储加载所有配置
    await loadAllSettingsFromLocal();

    // 统一更新所有 UI（岗位、关键词、设置项）
    updateAllUI();

    // 检查 AI 连接状态
    await checkAIConnection();

    // 加载已绑定的手机号
    const stored = await chrome.storage.local.get("hr_assistant_phone");
    if (stored.hr_assistant_phone) {
      boundPhone = stored.hr_assistant_phone;
      const phoneInput = document.getElementById("phone-input");
      const aiPhoneInput = document.getElementById("ai-phone-input");
      if (phoneInput) phoneInput.value = boundPhone;
      if (aiPhoneInput) aiPhoneInput.value = boundPhone;
    }

    // 加载并显示历史日志
    const logs = await loadLogs();
    const logContainer = document.getElementById("log-container");
    if (logContainer) logContainer.innerHTML = "";

    logs.forEach((log) => {
      const logEntry = document.createElement("div");
      logEntry.className = "log-entry";
      logEntry.style.display = "flex";
      logEntry.innerHTML = log.html;
      if (logContainer) logContainer.appendChild(logEntry);
    });

    if (logs.length === 0) {
      const logEntry = document.createElement("div");
      logEntry.className = "log-entry";
      logEntry.style.display = "flex";
      logEntry.innerHTML = `
				<span style="color: #666; margin-right: 8px;">></span>
				<span>系统就绪，等待开始...</span>
			`;
      if (logContainer) logContainer.appendChild(logEntry);
    }

    await loadState();

    // 绑定刷新指纹按钮
    const refreshFingerprintBtn = document.getElementById("refresh-fingerprint");
    if (refreshFingerprintBtn) {
      refreshFingerprintBtn.addEventListener("click", async () => {
        try {
          document.getElementById("fingerprint-display").textContent = "刷新中...";
          await deviceFingerprint.generateFingerprint();
          await displayFingerprint(deviceFingerprint);
        } catch (error) {
          console.error("刷新设备指纹失败:", error);
          document.getElementById("fingerprint-display").textContent = "获取失败";
        }
      });
    }

    // 初始化选项卡
    const savedTab = await chrome.storage.local.get("selected_tab");
    if (savedTab.selected_tab) {
      currentTab = savedTab.selected_tab;
    } else {
      currentTab = "ai";
    }
    switchTab(currentTab);

    // 绑定账号绑定按钮
    document.getElementById("bind-phone")?.addEventListener("click", async () => {
      const phone = document.getElementById("phone-input")?.value.trim();
      if (!phone) {
        addLog("请输入手机号", "error");
        return;
      }
      await bindPhone(phone);
    });

    document.getElementById("ai-bind-phone")?.addEventListener("click", async () => {
      const phone = document.getElementById("ai-phone-input")?.value.trim();
      if (!phone) {
        addLog("请输入手机号", "error");
        return;
      }
      await bindPhone(phone);
    });

    // 绑定选项卡切换事件
    document.querySelectorAll(".tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        const tabName = tab.getAttribute("data-tab");
        switchTab(tabName);
      });
    });

    // 绑定 AI 配置弹窗事件
    const aiConfigBtn = document.getElementById("ai-config-btn");
    if (aiConfigBtn) {
      aiConfigBtn.addEventListener("click", () => {
        showAIConfigModal();
      });
    }

    const aiConfigClose = document.getElementById("ai-config-close");
    if (aiConfigClose) {
      aiConfigClose.addEventListener("click", () => {
        hideAIConfigModal();
      });
    }

    const aiConfigSave2 = document.getElementById("ai-config-save2");
    if (aiConfigSave2) {
      aiConfigSave2.addEventListener("click", () => {
        saveAIConfig();
      });
    }

    // AI提示语自动保存
    const aiClickPrompt = document.getElementById("ai-click-prompt");
    if (aiClickPrompt) {
      let aiPromptSaveTimeout;
      aiClickPrompt.addEventListener("input", () => {
        clearTimeout(aiPromptSaveTimeout);
        aiPromptSaveTimeout = setTimeout(async () => {
          try {
            serverData.ai_config.clickPrompt = document
              .getElementById("ai-click-prompt")
              .value.trim();
            await saveSettings();
            addLog("AI提示语已自动保存", "info");
          } catch (error) {
            console.error("自动保存AI提示语失败:", error);
            addLog("自动保存AI提示语失败: " + error.message, "error");
          }
        }, 1000);
      });
    }

    // 加载设置
    const settings = await getSettings();
    const matchLimitInput = document.getElementById("match-limit");
    const enableSoundCheckbox = document.getElementById("enable-sound");
    const delayMinInput = document.getElementById("delay-min");
    const delayMaxInput = document.getElementById("delay-max");

    // 监听年龄选择变更
    document.getElementById("ageMin")?.addEventListener("change", saveSettings);
    document.getElementById("ageMax")?.addEventListener("change", saveSettings);

    // 监听学历选择变更
    document.querySelectorAll('input[id^="edu-"]').forEach((checkbox) => {
      checkbox.addEventListener("change", saveSettings);
    });

    // 监听性别选择变更
    document.querySelectorAll('input[id^="gender-"]').forEach((checkbox) => {
      checkbox.addEventListener("change", saveSettings);
    });

    // 绑定关键词相关事件
    const keywordInput = document.getElementById("keyword-input");
    const addKeywordBtn = document.getElementById("add-keyword");
    const addExcludeKeywordBtn = document.getElementById("add-exclude-keyword");
    const positionInput = document.getElementById("position-input");
    const addPositionBtn = document.getElementById("add-position");

    // 监听索要绑定点击事件
    document.querySelectorAll(".collect-phone").forEach((checkbox) => {
      checkbox.addEventListener("change", (e) => {
        document.querySelectorAll(".collect-phone").forEach((cb) => {
          cb.checked = e.target.checked;
        });
        saveSettings();
      });
    });
    document.querySelectorAll(".collect-wechat").forEach((checkbox) => {
      checkbox.addEventListener("change", (e) => {
        document.querySelectorAll(".collect-wechat").forEach((cb) => {
          cb.checked = e.target.checked;
        });
        saveSettings();
      });
    });
    document.querySelectorAll(".collect-resume").forEach((checkbox) => {
      checkbox.addEventListener("change", (e) => {
        document.querySelectorAll(".collect-resume").forEach((cb) => {
          cb.checked = e.target.checked;
        });
        saveSettings();
      });
    });

    if (!keywordInput || !addKeywordBtn || !addExcludeKeywordBtn || !positionInput || !addPositionBtn) {
      console.error("找不到关键词或岗位相关元素");
      addLog("⚠️ 系统错误：界面初始化失败", "error");
      return;
    }

    // 关键词输入框回车事件
    keywordInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addKeyword();
      }
    });

    // 岗位输入框回车事件
    positionInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addPosition();
      }
    });

    // 按钮点击事件
    addKeywordBtn.addEventListener("click", () => addKeyword());
    addExcludeKeywordBtn.addEventListener("click", () => addExcludeKeyword());
    addPositionBtn.addEventListener("click", () => addPosition());

    // 加载与/或模式设置（已在 updateAllUI 中处理，事件绑定保留）
    const andModeCheckbox = document.getElementById("keywords-and-mode");
    andModeCheckbox.addEventListener("change", (e) => {
      isAndMode = e.target.checked;
      saveSettings();
      addLog(`关键词匹配模式: ${isAndMode ? "全部匹配" : "任一匹配"}`, "info");
    });

    // 匹配限制和声音设置事件（值已在 updateAllUI 中填充）
    document.getElementById("match-limit")?.addEventListener("change", (e) => {
      serverData.matchLimit = parseInt(e.target.value) || 200;
      saveSettings();
      addLog(`设置匹配暂停数量: ${serverData.matchLimit}`, "info");
    });

    document.getElementById("enable-sound")?.addEventListener("change", (e) => {
      serverData.enableSound = e.target.checked;
      saveSettings();
      addLog(`${serverData.enableSound ? "启用" : "禁用"}提示音`, "info");
    });

    // 职位数据已在 updateAllUI 中渲染，重复的事件绑定保留

    // 绑定职位相关事件
    document.getElementById("position-input")?.addEventListener("keypress", (e) => {
      if (e.key === "Enter") {
        addPosition();
      }
    });

    document.getElementById("add-position")?.addEventListener("click", addPosition);

    document.getElementById("ai-position-input")?.addEventListener("keypress", (e) => {
      if (e.key === "Enter") {
        addPosition();
      }
    });

    document.getElementById("ai-add-position")?.addEventListener("click", addPosition);

    // 绑定岗位说明变化事件
    let descriptionSaveTimer = null;
    document.getElementById("job-description")?.addEventListener("input", () => {
      isEditingDescription = true;
      if (serverData.currentPosition) {
        serverData.currentPosition.description =
          document.getElementById("job-description").value;
        clearTimeout(descriptionSaveTimer);
        descriptionSaveTimer = setTimeout(() => {
          saveSettings();
          isEditingDescription = false;
        }, 500);
      }
    });

    // 绑定打招呼和下载按钮事件
    document.getElementById("scrollButton")?.addEventListener("click", () => {
      startAutoScroll();
    });

    document.getElementById("downloadButton")?.addEventListener("click", () => {
      alert("出于安全考虑,该功能已禁止使用");
    });

    // 绑定停止按钮事件
    document.getElementById("stopButton")?.addEventListener("click", () => {
      if (isRunning) {
        stopAutoScroll();
      }
      if (isDownloading) {
        stopDownload();
      }
    });

    // 绑定清除缓存按钮事件
    document.getElementById("clear-cache-btn")?.addEventListener("click", async (e) => {
      e.preventDefault();
      const confirmed = confirm("确定要清除所有缓存数据吗？\n\n提示：岗位配置会保留，仅清除运行记录和临时数据。");
      if (!confirmed) return;

      try {
        const response = await chrome.runtime.sendMessage({ action: "CLEAR_CACHE_KEEP_POSITIONS" });
        if (response && response.status === "success") {
          addLog("缓存已清除（岗位配置已保留）", "success");
          location.reload();
        } else {
          addLog("清除缓存失败: " + (response?.error || "未知错误"), "error");
        }
      } catch (error) {
        addLog("清除缓存失败: " + error.message, "error");
      }
    });

    updateJobDescription();
    addLog("设置加载完成", "success");

    // 监听延迟输入框变化
    document.getElementById("delay-min")?.addEventListener("change", saveSettings);
    document.getElementById("delay-max")?.addEventListener("change", saveSettings);

    // 点击频率设置
    document.getElementById("click-frequency")?.addEventListener("change", saveSettings);

    initializationComplete = true;
  } catch (error) {
    showError(error);
    initializationComplete = true;
  }
});

// ========== 消息监听器 ==========
chrome.runtime.onMessage.addListener(async (message, sender, sendResponse) => {
  if (message.type === "MATCH_SUCCESS") {
    const { name, age, education, university, extraInfo, clicked } = message.data;
    matchCount++;
    let logText = ` [${matchCount}] ${name} `;

    if (extraInfo && extraInfo.length > 0) {
      const extraInfoText = extraInfo
        .map((info) => `${info.type}: ${info.value}`)
        .join(" | ");
      logText += ` | ${extraInfoText}`;
    }

    if (clicked) {
      logText += " [已点击]";
    }

    addLog(logText, "success");

    if (serverData.enableSound) {
      playNotificationSound();
    }

    if (matchCount >= matchLimit) {
      stopAutoScroll();
      addLog(`已达到设定的打招呼数量 ${matchLimit}，自动停止`, "warning");
    }

    await saveState();
  } else if (message.type === "SCROLL_COMPLETE") {
    isRunning = false;
    await saveState();
    updateUI();
    addLog(`滚动完成，共匹配 ${matchCount} 个候选人`, "success");
    matchCount = 0;
  } else if (message.type === "LOG_MESSAGE") {
    addLog(message.data.message, message.data.type);
  } else if (message.type === "ERROR") {
    addLog(message.error, "error");
  }
});
