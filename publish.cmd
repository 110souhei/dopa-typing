@echo off
rem GitHub Pages に公開する。2回目からは、変更した分を反映する
chcp 65001 >nul
setlocal
cd /d "%~dp0"
set "REPO=dopa-typing"

where git >nul 2>&1 || (echo Git が見つかりません。 https://git-scm.com/ から入れてください。& goto fail)
where gh >nul 2>&1 || (echo GitHub CLI が見つかりません。 https://cli.github.com/ から入れてください。& goto fail)

call gh auth status >nul 2>&1 && goto signedin
rem 期限切れの GH_TOKEN が残っているとログインできないので、この画面の中だけ外す
set "GH_TOKEN="
set "GITHUB_TOKEN="
call gh auth status >nul 2>&1 && goto signedin
echo GitHub にログインします。ブラウザが開いたら、画面の指示どおりに進めてください。
call gh auth login --hostname github.com --git-protocol https --web || goto fail

:signedin
set "LOGIN="
set "USERID="
for /f "delims=" %%i in ('gh api user --jq .login') do set "LOGIN=%%i"
for /f "delims=" %%i in ('gh api user --jq .id') do set "USERID=%%i"
if not defined LOGIN goto fail

echo.
echo 公開先  https://%LOGIN%.github.io/%REPO%/
echo ソース  https://github.com/%LOGIN%/%REPO%
echo このフォルダの中身が、だれでも見られる状態で公開されます。
choice /c YN /m "公開しますか"
if errorlevel 2 (echo 中止しました。& goto done)

if not exist ".git" (git init -q -b main || goto fail)
git add -A || goto fail
rem メールアドレスが公開されないよう、GitHub の匿名アドレスで記録する
git diff --cached --quiet || git -c user.name="%LOGIN%" -c user.email="%USERID%+%LOGIN%@users.noreply.github.com" commit -q -m "ドパタイピングを更新" || goto fail

call gh repo view "%LOGIN%/%REPO%" >nul 2>&1 || call gh repo create "%REPO%" --public --description "打った文字が弾になるタイピングゲーム" || goto fail
git remote get-url origin >nul 2>&1 || git remote add origin "https://github.com/%LOGIN%/%REPO%.git"
git -c credential.helper= -c credential.helper="!gh auth git-credential" push -u origin HEAD:main || goto fail

call gh api "repos/%LOGIN%/%REPO%/pages" >nul 2>&1 || call gh api -X POST "repos/%LOGIN%/%REPO%/pages" -f "source[branch]=main" -f "source[path]=/" >nul || goto fail

echo.
echo できました。1〜2分で次のURLから遊べます。
echo https://%LOGIN%.github.io/%REPO%/
goto done

:fail
echo.
echo うまくいきませんでした。上に出ているメッセージを確認してください。
:done
echo.
pause
