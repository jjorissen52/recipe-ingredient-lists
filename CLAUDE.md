# Recipe-DL Project Overview

## What This Project Does

An automated recipe PDF downloader that uses Playwright to scrape and save recipes from veganricha.com as PDF files.

## Key Components

### Files
- **index.js** - Main script that handles the downloading logic
- **recipes.txt** - Configuration file containing recipe URLs to download (newline-delimited with comment support)
- **pdfs/** - Output directory where generated PDFs are saved
- **package.json** - Node.js project configuration with Playwright dependency

### How It Works

1. Loads recipe URLs from `recipes.txt`
2. Launches a Chromium browser using Playwright
3. For each recipe:
   - Converts the URL to a print-friendly format (`/wprm_print/{slug}`)
   - If that fails (redirects to homepage), navigates to original URL and clicks the print button
   - Generates a PDF with A4 format and 0.5-inch margins
   - Saves with a sanitized filename based on the URL slug
4. Provides a summary of successful/failed downloads

## Configuration

```javascript
CONFIG = {
  outputDir: "./pdfs",
  pdfOptions: {
    format: "A4",
    margin: { top: "0.5in", right: "0.5in", bottom: "0.5in", left: "0.5in" },
    printBackground: true,
  },
  timeout: 30000, // 30 seconds per page
}
```

## Usage

```bash
# Download all recipes in recipes.txt
npm run download

# Test mode - only process first recipe
npm run test
```

## Current State

- Browser runs in visible mode (`headless: false`) for debugging
- Currently configured with 2 example recipes:
  - Creamy Tortellini Soup
  - Marry Me Tofu
- Handles fallback when direct print URLs fail

## Recipe File Format

The `recipes.txt` file uses a simple newline-delimited format with comment support:

```
# Lines starting with # or // are treated as comments
# You can also add inline comments after URLs

https://www.veganricha.com/creamy-tortellini-soup/  # Creamy Tortellini Soup
https://www.veganricha.com/marry-me-tofu/  // Marry Me Tofu

# Just add one URL per line
https://www.veganricha.com/another-recipe/
```

**Features:**
- One URL per line
- Lines starting with `#` or `//` are ignored
- Inline comments after URLs using `#` or `//` (separated by whitespace)
- Empty lines are ignored
