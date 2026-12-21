// 在读取模型目录和创建服务前固定定制版策略。用户选择的第三方服务继续使用原有认证。
process.env.OPENCODE_DISABLE_FREE_MODELS = "1"
process.env.OPENCODE_DISABLE_MODELS_FETCH = "1"
process.env.OPENCODE_DISABLE_AUTOUPDATE = "1"
process.env.OPENCODE_RUNE_RESTRICT_NETWORK = "1"
process.env.OPENCODE_WIN7 = "1"
