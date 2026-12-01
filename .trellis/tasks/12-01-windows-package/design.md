# Windows 打包设计

electron-builder 的 `extraResources` 放入 `media-engine.exe` 和 FFmpeg DLL。运行时先查找用户配置的引擎路径，再查找包内默认路径。

打包脚本不复制 `pro/`。插件宿主继续按运行时是否存在 Pro 注册。

总验收记录写在本任务目录，不写进可分享工程文件。

## Rollback

打包配置失败时，开发态 `electron-vite` 仍是可用入口。不要为了打包改动协议和媒体契约。
