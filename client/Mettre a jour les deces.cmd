@echo off
rem Met a jour deces.txt.gz a partir de data.gouv.fr (voir outils\mise-a-jour.ps1).
rem Double-clic suffit ; les options du script restent utilisables, ex. : -From 2000
chcp 65001 >nul
title Mise a jour du fichier des deces
echo.
echo  Mise a jour du fichier des personnes decedees - INSEE, data.gouv.fr
echo  Premiere fois : 10 a 20 minutes selon la connexion, 3 Go d'espace disque.
echo  Les fois suivantes : 2 a 3 minutes.
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0outils\mise-a-jour.ps1" -Cache "%~dp0outils\cache" -Out "%~dp0deces.txt.gz" %*
if errorlevel 1 (
  echo.
  echo  La mise a jour a echoue. Verifiez la connexion Internet puis relancez.
  echo  Le fichier deces.txt.gz precedent, s'il existe, reste utilisable.
) else (
  echo.
  echo  Termine. Ouvrez "Croisement deces.html" et choisissez le fichier deces.txt.gz
)
echo.
pause
