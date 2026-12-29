# Отдельный preview редактора (не рабочий NUC)

Это запуск для конкретной проверенной **экспериментальной ветки**, не обновление
рабочего редактора. После интеграции браузера и live CLI используйте согласованный
интеграционный commit SHA; #4 сам по себе ещё не содержит готового UI.
Ничего не копируйте поверх текущего checkout или каталога данных.

## Самый простой путь: Node 24, без Docker

На NUC создайте отдельный checkout, не используйте рабочий репозиторий:

```bash
git clone https://github.com/Palgogo/SIGameMaker.git ~/apps/SIGameMaker-preview
cd ~/apps/SIGameMaker-preview
git checkout --detach <reviewed-preview-commit-sha>
cd self-hosted
node --version  # v24.x
bash preview.sh init
bash preview.sh node
```

По умолчанию используется только `127.0.0.1:4180` и новый каталог
`~/.local/state/sigamemaker-preview/4180` (или XDG_STATE_HOME).
Именованный каталог уже существует? Не перезаписывайте его: можно запускать
помеченный существующий preview либо выбрать совершенно новый путь и порт.
Например, для второго preview:

```bash
export PREVIEW_PORT=4174
export PREVIEW_DATA_DIR="$HOME/.local/state/sigamemaker-preview/candidate-4174"
bash preview.sh init
bash preview.sh node
```

Остановить Node: Ctrl+C. Повторный запуск сохраняет только этот preview.
Порт 4173 (рабочий), непомеченный существующий каталог и рабочий `./data`
запрещены скриптом. Другой занятый порт приведёт к отказу запуска; не
останавливайте чужой сервис. `WORKSPACE_PREVIEW=1` включает тестовый API,
**не миграцию**. Проверка из другого терминала на NUC (с теми же переменными):

```bash
bash preview.sh probe
```

На свежей копии ожидается `"migrated":false`. Только после сознательного
подтверждения миграции в новом интерфейсе (либо явной POST по инструкции API)
будет создан workspace. В обычной версии #4 до браузерной интеграции после
миграции legacy UI будет read-only; не активируйте переход раньше времени.

## Docker Compose (если удобно)

После того же `init` выполните **из отдельного checkout**:

```bash
bash preview.sh docker-up
bash preview.sh docker-ps
bash preview.sh probe
bash preview.sh docker-logs
bash preview.sh docker-down
```

Скрипт выбирает отдельный Compose project
`sigamemaker-preview-<port>-<hash-dir>`, отдельный bind mount и порт loopback,
без перезапуска на загрузке, без privileged, с read-only root filesystem.
Поддерживается только локальный Unix-сокет Docker, не remote context.
При rootful Docker контейнер использует текущие UID/GID; обычный пользователь,
не `sudo`. При rootless Docker UID 0/GID 0 внутри контейнера отображаются в
непривилегированного владельца rootless-демона на хосте. Это устраняет
известную ошибку `EACCES: mkdir /data/blobs` при использовании host UID 1000
внутри rootless namespace. Никаких `chmod 777`, `sudo chown -R` по
рабочему каталогу или запуска привилегированного контейнера.

Ошибка `all predefined address pools have been fully subnetted` означает, что
Docker bridge не смог выделить новую сеть. Не удаляйте существующие сети,
не запускайте `docker network prune`, не меняйте адресные пулы daemon ради
preview. Остановите только preview через `bash preview.sh docker-down` и
используйте Node 24, который не создаёт Docker-сеть. Rootless host networking
может быть отдельным сетевым пространством RootlessKit и не обеспечивать
доступ с хоста; этот рецепт сознательно не обещает host-mode обход.
Физическая проверка rootless на NUC остаётся ручным этапом. Compose CI проверяет
обычный Linux Docker.

## Если нужен тест на копии текущих данных

Свежий пустой preview предпочтительнее. Прежде чем копировать реальные данные:

1. Закройте вкладки рабочего редактора. В его **рабочем** checkout остановите
   только редактор согласованной командой Compose; это отдельный намеренный
   шаг, который скрипт preview никогда не выполняет.
2. Создайте приватный архив **всей** директории данных, включая legacy
   state/history/blobs, любые workspace.json/workspace-drafts и originals,
   если они существуют. Например, из рабочего `self-hosted/` (источник
   предполагается `./data`, убедитесь в пути):

   ```bash
   umask 077
   mkdir -p "$HOME/private-backups"
   backup="$HOME/private-backups/sigamemaker-data-$(date +%F-%H%M%S).tar.gz"
   tar -C "$PWD" -czf "$backup" data
   sha256sum "$backup" > "$backup.sha256"
   sha256sum -c "$backup.sha256"
   ```

3. Пока рабочий редактор остановлен (или используйте проверенный offline
   snapshot), переключитесь на **новый** preview checkout. Не выполняйте
   init перед copy; целевой каталог обязан отсутствовать.

   ```bash
   cd ~/apps/SIGameMaker-preview/self-hosted
   export PREVIEW_PORT=4180
   export PREVIEW_DATA_DIR="$HOME/.local/state/sigamemaker-preview/copied-4180"
   bash preview.sh copy /absolute/path/to/working/self-hosted/data --confirm-stopped
   ```

   Скрипт отклоняет symlink/необычные файлы, пересечение source/destination,
   существующий destination, копирует только в новую staging-директорию
   (reflink если поддерживается, никогда hardlink к исходнику), сравнивает
   байты через diff и публикует с no-clobber. Источник не модифицируется.
   Если original-каталог уже был workspace, скопированная копия тоже может
   быть мигрирована — это данные snapshot, не новая миграция.
4. Запустите обратно обычный рабочий редактор **из рабочего checkout** той же
   командой/Compose, которую использовали раньше. Только затем запустите
   отдельный preview. Проверяйте probe, затем подтверждайте миграцию
   исключительно на другом порту/копии.

Для отката остановите только preview. Рабочий checkout, его путь данных и
сервис оставались отдельными; не копируйте мигрированный workspace поверх
старого state. Если хотите заново проверить миграцию, сделайте ещё одну
отдельную копию backup в новый каталог. Сохраните или архивируйте прежний
preview, если в нём возникли новые проекты; не удаляйте его автоматически.
Перед возможным будущим переносом на рабочий NUC нужен отдельный reviewed
план и резервная копия.

## Безопасный доступ с ноутбука

На NUC preview слушает только loopback. У приложения нет логина. Не
публикуйте порт 4180 через роутер, Cloudflare/Funnel или 0.0.0.0.
Предпочтительно SSH-туннель через доверенный Tailscale-адрес NUC:

```bash
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:4180:127.0.0.1:4180 user@NUC_TAILSCALE_NAME_OR_IP
```

Откройте http://127.0.0.1:4180/ на ноутбуке, сохраните терминал открытым.
Существующий Tailscale Serve на 8443 (рабочий 4173) не меняйте.
Если нужен отдельный Serve HTTPS, сначала проверьте свободный порт и
tailnet ACL; используйте отдельное правило (например 8444 → localhost:4180),
не заменяйте существующий 8443. Только Serve внутри tailnet, не Funnel.
Эта инструкция не запускает ни SSH, ни Tailscale Serve автоматически.

## Проверки

```bash
cd self-hosted
node tests/preview-launch.mjs
```

Нейтральный тест использует временный source/copy, проверяет отказ на
рабочий каталог/порт, no-clobber, отсутствие автоматической миграции, затем
явную миграцию только в копии и неизменность байтов исходного state/history/blob.
CI отдельно запускает Compose на временном каталоге с реальным HTTP probe и
перезапуском. Это не проверка физического NUC.
