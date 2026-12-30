# SIGameMaker

[English](README.md) · [Релизы](https://github.com/Palgogo/SIGameMaker/releases)

**Локальный редактор паков SIGame (.siq) для компьютера или домашнего сервера.** Собирайте игру из нескольких паков, редактируйте вопросы через игровое поле, смотрите предпросмотр для зрителей и помогайте себе агентом через Rust CLI. Черновики и медиа остаются у вас.

![Два открытых пака, вкладки раундов, игровое поле и предпросмотр зрителя](docs/screenshots/workspace-board.png)

[Галерея реальных скриншотов](docs/demo.md) · [Видео переноса темы через CLI (GIF)](docs/screenshots/cli-live-copy.gif)

| Инструмент | Для чего |
| --- | --- |
| **SIGameMaker** (этот репозиторий) | Редактор, сборка и экспорт в браузере |
| [siq-pack CLI](https://github.com/Palgogo/SI/blob/linux/rust/docs/siq-pack-agent.md) | Проверка и сборка файлов офлайн, редактирование открытого рабочего пространства через агента |
| [SIGame для Linux](https://github.com/Palgogo/SI/blob/linux/docs/linux/README.ru.md) | Ведение игры офлайн со вторым экраном/проектором; отдельный предварительный релиз C# |

## Быстрый старт

Стабильный нативный редактор [v2026.12.29.100](https://github.com/Palgogo/SIGameMaker/releases/tag/v2026.12.29.100) и CLI доступны для Linux **x86_64** (Arch/Omarchy, Debian 12+, Ubuntu 24.04+). Node.js 24 уже входит в пакет редактора.

### Arch / Omarchy

Посмотрите [исходный код закреплённой версии установщика](https://github.com/Palgogo/SIGameMaker/blob/b6665112e105c88c662d4d5712990bac9962ae7c/packaging/feed/arch-bootstrap.sh), затем выполните однократное подключение и установку:

```bash
bash -c 'f=$(mktemp) && curl -fsSLo "$f" https://raw.githubusercontent.com/Palgogo/SIGameMaker/b6665112e105c88c662d4d5712990bac9962ae7c/packaging/feed/arch-bootstrap.sh && bash "$f" --install; r=$?; rm -f -- "$f"; exit "$r"'
```

Скрипт сам проверит закреплённый ключ и подпись базы, выполнит **полное обновление системы** и установит оба пакета. `--setup` вместо `--install` только подключит репозиторий, `--check` лишь проверит подписи. Дальше обычный Omarchy update (на Arch — полный `pacman -Syu`); [подробности](packaging/feed/README.md#arch--omarchy).

### Debian / Ubuntu

Сначала [проверьте ключ](packaging/feed/README.md#one-time-client-bootstrap-after-activation), затем [подключите подписанный APT-репозиторий](packaging/feed/README.md#debian--ubuntu).

### Запуск

1. Запустите от обычного пользователя:

   ```bash
   sigamemaker --version
   siq-pack --version
   sigamemaker run
   ```

2. Откройте [http://127.0.0.1:4180](http://127.0.0.1:4180), нажмите **«Включить рабочее пространство»**, подтвердите перенос на отдельном экземпляре, затем создайте новый пак или нажмите «Открыть .siq». Исходный .siq остаётся нетронутым.

**Не перепутайте порты:** нативный редактор использует **4180**, старый Docker/запуск из исходников — **4173**. Native не переносит данные автоматически, не запускается как root и не открывает сервис публично.

## Что уже работает

- Несколько сохранённых паков; вкладки паков и раундов; выбор вопроса по цене на игровом поле.
- Предпросмотр вопроса и раскрытия, редактирование текста, изображений, аудио/видео, альтернативных ответов, цены, времени и комментария ведущему.
- Перенос тем и раундов между черновиками через CLI, предварительная проверка и ревизии для защиты от конфликтов.
- Импорт с диагностикой, опциональное хранение исходного SIQ и отчёта, история и восстановление версий.

В [визуальном руководстве](docs/demo.md) показаны редактор вопроса, раскрытие ответа, узкий экран, диагностика импорта и перенос темы через CLI на разрешённом демонстрационном паке.

Чтобы подключить агента после активации рабочего пространства, начните с чтения:

```bash
siq-pack ws --url http://127.0.0.1:4180 list --json
siq-pack ws agent-help --json
siq-pack ws schema --json
```

[Руководство по workspace CLI](https://github.com/Palgogo/SI/blob/linux/rust/docs/siq-pack-workspace.md) содержит команды с профилями, безопасный preview, загрузку медиа и перенос тем. Команды записи выполняются только с явным `--execute`; проверяйте ревизию после изменений в браузере или CLI.

## Документация

- [Первый пак, экспорт и резервная копия (EN)](docs/getting-started.md).
- [Подключение подписанного репозитория и обновления](packaging/feed/README.md) · [ручная установка, копирование данных и откат](packaging/linux/RELEASE.md).
- [Docker Compose и разработка](self-hosted/README.md) · [Workspace API](self-hosted/workspace-live-api.md).
- [История версий](CHANGELOG.md) · [План задач](ROADMAP.md).

Поддержка SIQ 4/5 не полная. Не удаляйте оригиналы до проверки экспорта в игре: проверка архива и наличие медиа не гарантируют воспроизведение всех сценариев и кодеков.

## Авторство

Независимый форк [KarkaPlay/SIGameMaker](https://github.com/KarkaPlay/SIGameMaker) Сергея Карпушкина, серверная версия основана на [ревизии 87e468b](https://github.com/KarkaPlay/SIGameMaker/tree/87e468bc920826d1f8d48bb828d2c67115e78d08). Исходное браузерное приложение сохранено в `si-studio/`, локальная версия — `self-hosted/`. Изменения автоматически между ними не переносятся. [Исходный README](README.upstream.md). Формат SIQ и игра — [VladimirKhil/SI](https://github.com/VladimirKhil/SI).

[Лицензия MIT](LICENSE) · [Лицензия fflate](self-hosted/web/vendor/fflate.LICENSE).
