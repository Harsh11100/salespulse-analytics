---
title: SalesPulse Analytics
emoji: 📊
colorFrom: blue
colorTo: indigo
sdk: static
app_file: index.html
pinned: false
---

# SalesPulse Analytics

**[Live demo](https://huggingface.co/spaces/hhgww/salespulse-analytics)**

A sales dashboard that runs fully in the browser. Upload a CSV or Excel file and explore revenue, profit, orders, products and regions.

## Features

- KPI cards: revenue, profit, orders, average order value, profit margin
- Monthly trends, category and region charts, top 10 products, profitability table
- CSV and XLSX upload, column matching, data quality checks
- Date, category and region filters
- Download of filtered data and an analytical summary as CSV

## Built with

HTML, CSS, JavaScript, Plotly.js, PapaParse and SheetJS. No backend and no paid services.

## Data format

| Column | Required |
|---|---|
| Order ID | Yes |
| Order Date (2026-01-31, 31/01/2026 or an Excel date) | Yes |
| Product Name | Yes |
| Category | Yes |
| Region | Yes |
| Sales | Yes |
| Profit | Yes |
| Quantity | No |

Other column names can be matched on screen. Only the first sheet of an Excel file is read.

`sample_sales.csv` is made-up data for demonstration.

## Privacy

Files are read in your browser and are not uploaded or stored.

## Run on your computer

In the project folder run `python -m http.server`, then open http://localhost:8000
