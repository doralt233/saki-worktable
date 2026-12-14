# 双端更新

每次功能更新或修复都要同步到 Android 和 Windows。共享功能在共用源码中维护，复测两端入口。发布时重新构建 APK、Windows 安装包与免安装完整应用压缩包，更新 D 盘 Making 发布目录与 CampusFlow-App 运行目录，并独立上传至 GitHub Releases（桌面端不再内嵌 APK）。
