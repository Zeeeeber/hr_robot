# HR Robot - 招聘助手浏览器扩展

自动在招聘平台上筛选候选人、批量打招呼的 Chrome 扩展。

## 功能

- **免费版**：基于关键词（包含/排除）自动筛选候选人并打招呼
- **AI 版**：接入 DeepSeek API，使用大模型智能判断候选人是否匹配岗位

## 支持平台

Boss直聘 / 拉勾网 / 智联招聘 / 猎聘 / 猎聘H5 / 58同城

## 安装

1. 下载代码到本地
2. 打开 `chrome://extensions/`
3. 开启右上角 **开发者模式**
4. 点击 **加载已解压的扩展程序**
5. 选择 `HR-robot` 文件夹

## 使用

### 免费版

1. 打开扩展，切换到 **免费版**
2. 添加岗位名称和筛选关键词
3. 前往招聘平台页面，点击 **开始**

### AI 版

1. 切换到 **AI版**，点击右上角 **AI配置**
2. 填入你的 DeepSeek API Key（需自行在 [platform.deepseek.com](https://platform.deepseek.com) 获取和充值）
3. 填写岗位要求，AI 自动评估每位候选人

## 配置说明

| 参数 | 说明 |
|------|------|
| 打招呼暂停数 | 成功打招呼多少个后自动停止（默认 200） |
| 随机延迟 | 每次操作间隔的随机秒数（默认 3-5 秒） |
| 点击频率 | 每浏览 10 个候选人中点击查看的数量（1-10，默认 7） |
| 索要手机号/微信/简历 | 打招呼时是否向候选人索取联系方式 |

## DeepSeek API Key

需要自备 API Key：
1. 注册 [DeepSeek 开放平台](https://platform.deepseek.com)
2. 在个人中心充值
3. 将 Key 填入扩展的 AI 配置中

## 开发记录

### 2026-06-10 重构与修复

- 插件更名为 **HR Robot**
- 修复账号绑定功能（bindPhone 函数丢失，导致绑定按钮无响应）
- 修复岗位信息刷新后丢失的问题（初始化代码重复覆盖数据）
- 修复 checkbox 字段名不一致（collectPhone/collectWechat -> phone/wechat）
- 删除底部残留的重复变量声明
- 添加广告栏（keekuu.com 合作推广）
- 提交并推送到 GitHub

## 目录结构

```
HR-robot/
├── manifest.json              # 扩展配置
├── config.js                 # API 配置
├── background.js             # Service Worker
├── popup/
│   ├── index.html            # 扩展界面
│   └── index.js              # 界面逻辑
├── content_scripts/
│   ├── index.js              # 核心自动化脚本
│   ├── resume_downloader.js   # 简历下载
│   └── sites/                # 各平台解析器
└── utils/
    ├── fp.min.js             # 设备指纹
    └── api.js                # API 工具
```
