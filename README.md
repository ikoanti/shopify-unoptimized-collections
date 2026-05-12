# Shopify Unoptimized Collections Checker

A JavaScript script designed to be run directly in the browser's Developer Tools console. It automatically scans a Shopify store for collections that are "unoptimized" (i.e. having no description or a description with fewer than 300 words). The script outputs a color-coded summary to the console and auto-downloads the results as a CSV file.

## Features
- **No authentication required:** Uses the public Storefront JSON API (`/collections.json`) and fetches HTML pages to parse descriptions.
- **Throttling:** Implements delays between requests to stay under Shopify's rate limits.
- **Accurate Extraction:** Extracts descriptions from rendered HTML to capture descriptions set via metafields or theme sections, instead of relying purely on the plain `body_html` field.
- **CSV Export:** Automatically generates and downloads a CSV file with the collection handles, titles, URLs, word count, and identified issues.

## Usage
1. Open your web browser and navigate to the public storefront of the target Shopify store.
2. Open the Developer Tools console.
3. Copy the entire contents of `shopify-unoptimized-collections.js`.
4. Paste the script into the console and press `Enter`.
5. Wait for the script to finish scanning. A CSV file named `shopify-unoptimized-collections.csv` will automatically download once complete.
