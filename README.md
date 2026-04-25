# Google Form Cloner

A powerful set of Node.js scripts designed to flawlessly scrape the structure and visual assets of an existing Google Form, and completely clone it to your own Google Account using Google Apps Script (GAS).

## Features
- **Accurate Schema Extraction**: Scrapes the entire multi-page structure of any Google Form, including questions, options, sections, and scale parameters.
- **Media Downloading**: Automatically downloads and stores embedded images.
- **100% Reliable Generation**: Bypasses browser automation blocks and Google's bot detection by mapping the scraped data directly into Google's native `FormApp` API.
- **Base64 Image Embedding**: Encodes local images into raw base64 data to perfectly embed them natively into the generated Google Form without relying on flaky third-party uploaders or Google Drive pickers.

## Prerequisites
- Node.js (v18 or higher recommended)
- A Google Account with [Google Apps Script API enabled](https://script.google.com/home/usersettings).

## Installation

1. Clone or download this repository.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Install the Google Clasp CLI globally (optional but recommended):
   ```bash
   npm install -g @google/clasp
   ```

## Usage Guide

### Step 1: Scrape the Original Form
Run the scraper against your target Google Form URL to generate `form_data.json` and download the associated assets to the `images/` directory.

```bash
node scrape_google_form.mjs "https://docs.google.com/forms/d/e/.../viewform"
```

### Step 2: Generate the Google Apps Script
Use the generator script to read the scraped data and local images, and construct a complete Google Apps Script project inside the `gas/` directory.

```bash
node generate_gas_script.mjs
```
*This will create `gas/Code.js` and `gas/appsscript.json`.*

### Step 3: Authenticate with Google
Log in to the Clasp CLI so you can push code to your Google Account.

```bash
npx @google/clasp login
```
*Follow the URL provided in your terminal, select your Google Account, and click "Allow".*

### Step 4: Deploy and Create the Form
Initialize a new standalone Apps Script project and push the generated code to Google's servers.

1. Navigate to the generated directory:
   ```bash
   cd gas
   ```
2. Create a new Google Apps Script project:
   ```bash
   npx @google/clasp create --type standalone --title "Form Generator"
   ```
3. Push your code:
   ```bash
   npx @google/clasp push -f
   ```
4. Open the Apps Script Editor in your browser:
   ```bash
   npx @google/clasp open
   ```

### Step 5: Execute the Script
In the Google Apps Script editor that opened in your browser:
1. Click the **▷ Run (Jalankan)** button at the top toolbar.
2. Google will prompt you to authorize the script (Review Permissions -> Advanced -> Go to script (unsafe) -> Allow).
3. Once execution completes, check the **Execution log** at the bottom of the screen. It will print the edit URL of your brand new, perfectly cloned Google Form!

## Troubleshooting

- **Images not downloading**: Some heavily restricted forms use obscure iframes for images. The scraper relies on standard `<img>` tags and `FB_PUBLIC_LOAD_DATA_`.
- **Clasp Login errors**: Ensure you have enabled the Google Apps Script API in your account settings (link in prerequisites).
- **Playwright errors**: If you previously tried `create_google_form.mjs`, be aware that Google frequently blocks automated Chromium instances ("Google Chrome for Testing"). Use the GAS approach (`generate_gas_script.mjs`) instead for a reliable experience.
