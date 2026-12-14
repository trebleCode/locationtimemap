# Location Time Map

A polished Manifest V3 Chrome extension that converts US ZIP codes, latitude/longitude, countries, country/state or province names, and street addresses into a map and live clocks.

## Features

- Opens from the Chrome toolbar.
- Accepts coordinates, US ZIP codes, countries, regions, and street addresses.
- Displays local time and UTC in real time.
- Reuses clock formatters and display elements in the popup and preview for lightweight per-second updates.
- Uses Open-Meteo/OpenStreetMap geocoding by default.
- Supports an optional Google Geocoding API key stored locally in Chrome.
- Includes reset behavior that clears the current result without reloading the popup.
- Includes persistent futuristic light and dark themes with a compact header toggle.

## How to install

### One-click setup on Windows

1. Download the [latest project ZIP](https://github.com/trebleCode/locationtimemap/archive/refs/heads/master.zip).
2. In Downloads, right-click the ZIP, choose **Extract All**, then open the extracted folder.
3. Double-click `Install-Location-Time-Map.bat`.
4. Chrome opens the Location Time Map profile. Pin the extension from Chrome's Extensions menu to keep its icon on the toolbar.
5. For later sessions, use the **Location Time Map** shortcut created on your desktop.

This launcher keeps the extension in `%LOCALAPPDATA%\LocationTimeMap` and uses a separate Chrome profile, leaving your regular Chrome profile unchanged. Run the `.bat` from the extracted folder. The current launcher can also download missing installer or project files from this repository; an internet connection is required. If a download fails, the message explains how to retry or use the ZIP instead. Replace older launcher copies with the one from the latest ZIP; older copies may still look for the PowerShell script in the wrong folder. It does not silently install the extension into your existing profile or through the Chrome Web Store.

### Option 1: Install from this GitHub repository

1. Open the repository in a web browser.
2. Click **Code**, then select **Download ZIP**.
3. Extract the downloaded ZIP file to a permanent folder, such as:
   - Windows: `C:\Users\YourName\Extensions\locationtimemap`
   - macOS or Linux: `~/Extensions/locationtimemap`
4. Open Chrome and enter `chrome://extensions` in the address bar.
5. Turn on **Developer mode** using the switch in the upper-right corner.
6. Click **Load unpacked**.
7. Select the extracted folder that contains `manifest.json`.
8. Pin **Location Time Map** from Chrome’s Extensions menu if you want it available directly beside the address bar.

### Option 2: Clone with Git

```powershell
git clone https://github.com/trebleCode/locationtimemap.git
cd locationtimemap
```

Then repeat steps 4–8 above and select the cloned `locationtimemap` folder.

### Verify the installation

- A Location Time Map puzzle/target icon should appear in Chrome’s Extensions menu.
- Opening the extension should show the location search popup.
- The moon or sun control switches between dark and light themes.
- The circular-arrow control clears the current location and results.

## How to use

1. Click the Location Time Map icon in Chrome.
2. Enter one supported location format:
   - US ZIP code: `10001`
   - Latitude/longitude: `40.7128, -74.0060`
   - Country: `Japan`
   - Country and region: `Ontario, Canada`
   - US state: `Texas` or `Texas, USA`
   - Street address: `10 Downing Street, London`
3. Click **Locate** or press Enter.
4. Review the map, local time, and UTC.
5. Click the theme button to switch visual modes.
6. Click the reset button to clear the search and return to the initial view.

## Interactive preview

Open the [interactive Location Time Map mock](https://treblecode.github.io/locationtimemap/) to pan and zoom the live OpenStreetMap preview and switch between example locations. GitHub README pages cannot embed interactive iframes, so this separate GitHub Pages page provides the live experience.

## Screenshots

The screenshots below use mock location data for documentation purposes. The location-result screenshot includes a visible OpenStreetMap preview for New York.

### Dark theme — empty search

![Location Time Map dark theme](docs/screenshots/dark-default.png)

### Dark theme — New York location result

![Location Time Map New York result](docs/screenshots/dark-location-result.png)

### Light theme

![Location Time Map light theme](docs/screenshots/light-default.png)

## Optional Google Geocoding API key

Open **Geocoding settings** in the popup to save a Google Geocoding API key. The key and theme preference are stored in your Chrome profile. Open the popup from the installed extension; a standalone `popup.html` page does not have Chrome extension storage and reports that clearly. If Chrome cannot read or save settings, the popup displays the storage error; a failed key save keeps the entered key available to retry. Without a key, the extension uses Open-Meteo and OpenStreetMap geocoding fallback services.

## Tests

Node.js 18 or newer is required. The project has no third-party test dependencies.

```powershell
npm test
```

Run `npm test` from the project folder to execute the automated checks. The suite covers Manifest V3 and popup structure, location parsing and result validation, mocked popup lookup success, timeout and reset behavior, settings storage failures and unavailable storage, installer wiring and bootstrap guidance, screenshots, and documentation. It does not launch Chrome or make live provider requests.

To perform syntax checks and run the complete suite in one command:

```powershell
npm run validate
```

Use `node --test tests/*.test.js` for a direct test run. The suite includes invalid coordinates, malformed location results, provider failures, and interrupted lookups.

## APIs and privacy

When a search is submitted, the location query is sent to Open-Meteo and, if its lookup fails, OpenStreetMap's Nominatim service. If configured, both the query and Google API key are sent to Google Geocoding instead. The selected coordinates are also sent to OpenStreetMap when the map is loaded. The optional Google API key is stored with `chrome.storage.local` in the browser profile. The extension does not save search history; external providers may process requests under their own privacy policies.
