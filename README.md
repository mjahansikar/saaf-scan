# Saaf Scan

## [▶ Open the app](https://mjahansikar.github.io/saaf-scan/)

This page is the code. The app itself is at https://mjahansikar.github.io/saaf-scan/

A document scanner that runs in the phone's browser. It finds the paper in a photo, straightens it, removes shadows and saves a clean PDF or JPG.

- Scans stay on the device. The app uploads nothing and needs no server.
- No OCR: it scans pages, it does not read the text.
- Modes: Clean, Photo, Gray, B & W, with a darkness slider.
- Reorder, rotate, crop and retake pages. ID cards go front and back on one A4 sheet.
- Interface in English, Arabic, Hindi, Chinese, French and Finnish.

## Run it

Open `index.html` in a browser. It is one self-contained file.

## Change it

- `src/ui.html`: screens, wording, saving and PDF
- `src/engine.js`: edge detection, straightening and clean-up
- `python3 build.py`: rebuilds `index.html` from `src/`

## Status

First version. Tested with generated photos in a phone-size desktop browser, not yet on real phones. Scans live in browser storage, so clearing browser data deletes them.
