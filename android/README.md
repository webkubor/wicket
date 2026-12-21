# Wicket Android 预览版

Android 8.0 及以上。首次打开可选「免登录体验」，示例邮箱不会发信。

## 从 Mac 搬入账号

1. 在带有安卓导出功能的 Wicket Mac 客户端，点击侧栏「账号」旁的手机图标。
2. 把下载目录里的 `wicket-accounts.json` 通过 USB 等可信方式传到手机。文件只包含格式标识和已启用的 IMAP 邮箱地址，仍属个人信息，导入后可删除两端文件。
3. 手机选「从 Mac 导入」。依次点开待连接的邮箱，输入该设备的授权码。Gmail 使用应用专用密码，其他邮箱需开启 IMAP 并生成授权码。也可以手动添加。

支持 Gmail、QQ、163、126 的标准域名。服务器由手机根据邮箱后缀确定。未连接的地址只在当前会话保留。授权码由 Android Keystore 保护的设备密钥加密保存。手机直接连接服务商，不经 Wicket 中转。导入是一次性操作，两端不会同步设置或授权。

## 预览范围

按账号读取最近 50 封收件箱邮件，搜索发件人和主题，筛选未读，查看文本正文，复制识别出的验证码，向单个收件人发送或回复纯文本。阅读不改变服务端已读状态。未提供附件、推送、后台收信、OAuth 登录或 Mac 端的 Agent 授权。暂未验证真实服务商收发，请勿作为唯一邮件客户端。

## 本地构建

使用 JDK 17、Android SDK Platform 36、Build Tools 36.0.0、curl、zip、unzip 和 shasum。设置 ANDROID_HOME，运行 `bash android/build.sh`。脚本从 Maven Central 下载并校验 Android Mail 与 Activation 1.6.7，用本地调试密钥签名。安装命令为 `adb install -r android/build/Wicket.apk`。请勿将调试包作为正式版分发。
