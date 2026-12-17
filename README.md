# Leadership Performance Portal - prototype (Approach 1: Excel upload portal)

Upload the performance tracker Excel -> it fills a database -> each leader clicks their name and sees their data ->
data can be edited on the portal -> export back to Excel at any time.

All numbers in `sample/Trial Performance Tracker.xlsx` are synthetic (it can be regenerated with `python tools/make_sample.py`).

## 1. What is in this folder

| File | What it does |
|---|---|
| `app.py` | Backend (Python Flask). Upload, edit, export and the database. |
| `excel_io.py` | Reads the tracker Excel (engagements + invoices) into the database and writes it back out in the real layout. |
| `static/` | The web pages: four tabs in Viscadia style. |
| `sample/`, `tools/` | Trial Excel (synthetic) and the script that makes it. |
| `Dockerfile`, `requirements*.txt` | For running on AWS. |

**The four tabs**

1. **Invoice Data** - every invoice raised (switch between Invoices - NPF and Invoices - Expense). Edit, add or delete. Actual months everywhere else come from here.
2. **Forecast Inputs** - one Excel-style table per stakeholder (same columns as your Forecast Inputs sheet) with a stakeholder dropdown. Add engagements, SOW, allocation and monthly estimates in the gold cells.
3. **Monthly Projections** - the main meeting view.
   - Stacked monthly bars: Actuals (grey), Secured (red), and optionally Probable (teal) and Possible (gold). Secured is always included.
   - Date range selector (Jan-26 to Jun-27), stakeholder filter, CY26 Plan line and CY25 actuals line.
   - Click any bar to see that month's breakup by Client, Project, Stakeholder, Project type or Status. The table total always equals the bar.
   - KPI strip (range total, CY26 LE, % of plan, gap to plan, YTD vs last year), a full-year Plan vs Actuals + Secured + Probable + Possible + Gap chart, and the numbers behind the chart.
4. **Source of Business** - 4a type of engagement (Cycle Support, Models, MR, Platforms, BD&L), 4b Top 50 / Spec Pharma / Emerging, 4c new vs continuing clients, 2022/2023 to the current year. Click a year to list the engagements or clients. The current year follows the Probable / Possible tick boxes.

**How the numbers are defined**

- Actual month = month up to "Actuals through". It is the sum of NPF invoices for that PO, month and allocation year (all statuses).
- Forecast month = engagement monthly estimate, counted only if its status is Secured, or Probable / Possible when ticked. On Hold, Lost and For 2027 are never counted.
- Plan (monthly) is read from the Dashboard sheet row "CY26 Plan"; CY25 actuals come from the invoices.
- SOB 2023 to 2025 come from the SOB PO Map sheet (fees before discounts). The current year is built from the Forecast engagements and mapped to buckets through the same PO map. Engagements whose PO is not on the map show as "Not yet allocated" with a dropdown to map them.
- New client = first year with fees (2011 onward). Continuing = billed in an earlier year. Discontinued = billed last year but not this year (Seagen after the Pfizer acquisition is not counted).

## 2. Run it on your computer (about 5 minutes)

You need Python 3.10 or newer (python.org).

```
cd leadership-portal
python -m venv venv
venv\Scripts\activate          # Mac/Linux: source venv/bin/activate
pip install -r requirements.txt
python app.py
```

Open http://127.0.0.1:5000 in your browser.

1. Click **Upload Excel** and choose `sample/Trial Performance Tracker.xlsx`.
2. Click a leader's name to see their summary, monthly chart and engagements.
3. Click **Edit** on a row to change status, SOW, planned amount or any month. **Add engagement** adds a new row.
4. Change **Latest actuals month** (top right) to move the actuals/forecast split. Invoiced YTD updates.
5. Click **Export to Excel**. On a leader's page it exports only that leader.

The local database is a file called `portal.db`; uploaded Excel files are kept in `uploads/`. Delete both to start fresh.

## 3. Using your real Excel (the "Monthly Performance Report" workbook)

The portal reads the engagements from the **Forecast** sheet and the invoices from **Invoices - NPF** and **Invoices - Expense (2026)**. It finds the right sheet by itself: it scans every sheet for a header row containing
**Client Name, Owner, Engagement Name and SOW ($)** and uses the best match (in your workbook that is the **Forecast** sheet,
not Forecast Inputs). After an upload the confirmation says which sheet was read.

What it reads from that sheet:

- Header row columns: `Client Name`, `Owner`, `CY`, `PO #`, `Engagement Name`, `Project Type`, `Status`, `SOW ($)`,
  `Start Date`, `End Date`, `T&E?`, `PTC?`, `T&E ($)`, `PTC ($)`, `CY Alloc %`, `Planned`.
- Month columns: dates (`Jan-27`) or bare month names (`Jan` ... `Dec`, taken to be in the year from the sheet title, e.g. "Forecast - 2026").
- The "Select Latest Actuals Month" cell sets the actuals month.
- Rows with no owner, or with `#N/A` in the client cell, are skipped and listed as warnings. A non-numeric SOW such as `TBD` is read as 0 with a warning.

What the portal calculates itself (the same as your sheet; checked against all rows of the Dec LE file):

- **2026 Sum** = total of the 2026 months
- **Leftover** = 2026 Sum minus Planned
- **Invoiced YTD** = total of the 2026 months up to the latest actuals month
- **2027 Total** = total of the 2027 months

**Owner codes.** Your tracker uses short codes in the Owner column. The full names are pre-filled from `owner_names.json`
(AR = Anindya Roy, VV = Vipul Vaid, HG = Himanshu Gurnani, RP = Rajat Parmar, AG = Aparajit Ghosh, KT = Krittika Tokas).
To change one, edit that file or use **Edit names** on the Forecast Inputs tab. Names typed on the portal win and are kept when you upload a new file.

**Status.** All statuses are shown (Secured, Probable, Possible, For 2027, On-Hold, Lost); the Forecast tab can filter by status.

If your headers are worded differently, add them to `HEADER_ALIASES` at the top of `excel_io.py`.
If a calculation differs from your sheet, change `_derive()` in `app.py` and the formulas in `build_workbook()` in `excel_io.py`.

**What the Excel export looks like.** A four-sheet workbook like your model: **Forecast Inputs** (one block per stakeholder, with live formulas that
pull actual months and totals from the invoice sheets), **Invoices - NPF**, **Forecast** (your Forecast layout with subtotal rows, status colours and shaded forecast months)
and **Invoices - Expense (2026)**. The file can be uploaded straight back into the portal. "Export Excel" on the Forecast Inputs tab with one stakeholder selected exports only that stakeholder.
If you have not uploaded invoices, actual months are plain editable numbers.

**Updating from the first version.** If you already ran the first version, keep your `portal.db` file: the new columns are added automatically.
(You can also just delete `portal.db` and upload again.)

## 4. Put it on AWS

The app runs as one container (website + backend), with a PostgreSQL database and an S3 bucket for uploaded files.
Everything below is done in the AWS console unless a command is shown. Your IT team may need to approve steps 1, 3 and 5.
I have not been able to test the AWS steps from here, so treat them as a guide and check against the current AWS docs.

**Step 1 - S3 bucket (stores every uploaded Excel as a backup)**
- S3 -> Create bucket, for example `yourfirm-leadership-portal-uploads`.
- Keep "Block all public access" on. Turn on Bucket Versioning and default encryption.

**Step 2 - Database (RDS PostgreSQL)**
- RDS -> Create database -> PostgreSQL, a small instance (for example db.t4g.micro), not publicly accessible.
- Create a database called `portal`. Note the endpoint, username and password. Store the password in AWS Secrets Manager.
- The connection string looks like `postgresql://USER:PASSWORD@ENDPOINT:5432/portal`.

**Step 3 - Build the image and push it to ECR**

```
aws ecr create-repository --repository-name leadership-portal --region <REGION>
aws ecr get-login-password --region <REGION> | docker login --username AWS --password-stdin <ACCOUNT_ID>.dkr.ecr.<REGION>.amazonaws.com
docker build --platform linux/amd64 -t leadership-portal .
docker tag leadership-portal:latest <ACCOUNT_ID>.dkr.ecr.<REGION>.amazonaws.com/leadership-portal:latest
docker push <ACCOUNT_ID>.dkr.ecr.<REGION>.amazonaws.com/leadership-portal:latest
```

**Step 4 - Run it with Amazon ECS Express Mode**
(AWS App Runner is closed to new customers since 30 April 2026, so use ECS Express Mode.)
- ECS console -> Express mode -> enter the image URI from Step 3.
- Choose the task execution role and infrastructure role (the console can create them).
- Customise: container port `8080`, health check path `/healthz`, and these environment variables / secrets:
  - `DATABASE_URL` = the PostgreSQL connection string (use a Secrets Manager secret for the password)
  - `S3_BUCKET` = your bucket name
  - `AWS_REGION` = your region
- Give the running task permission to write to the bucket (`s3:PutObject` on `arn:aws:s3:::<bucket>/uploads/*`) through a task role.
- Express Mode gives you a public HTTPS URL when it finishes deploying.

**Step 5 - Let the service reach the database**
- Put the RDS database in the same VPC as the service.
- In the database's security group, allow inbound port 5432 from the service's security group only.

**Step 6 - Share the link**
- Open the URL, click **Upload Excel** once to load the real tracker, then send the URL to the 6-7 leaders.

**Keeping the link private.** There is no login in this version, so anyone who has the link can open it. Options, lightest first:
1. Set `BASIC_AUTH_USER` and `BASIC_AUTH_PASS` as environment variables. The browser then asks for one shared username and password. Off by default.
2. Allow only your office/VPN IP addresses (AWS WAF or the load balancer's security group).
3. Add per-person sign-in later (Amazon Cognito or your company's single sign-on). This is also what lets each leader see only their own page.

## 5. How this maps to the email

| Email step | In this prototype |
|---|---|
| Excel stored in S3 | Every upload is saved to your S3 bucket (`S3_BUCKET`), or `uploads/` locally |
| Import job reads Excel into the database | `/api/upload` -> `excel_io.parse_workbook` -> database |
| SQL database | SQLite locally, RDS PostgreSQL on AWS (`DATABASE_URL`) |
| Backend API | `app.py` |
| Web portal | `static/` pages |
| Edit on the portal, export to Excel | Edit window, **Export to Excel** (same layout as your Forecast sheet, with formulas), every change is logged in the `audit_log` table |

One difference: the email mentions Lambda and CloudFront. This prototype runs as a single container instead, which is simpler to set up. It can be split into Lambda + S3/CloudFront later without changing the screens.

## 6. Limits of this prototype

- **Upload replaces everything.** Edits made in the portal are lost on the next upload unless you export first. The portal warns before replacing.
- **Everyone with the link sees every leader.** There is no per-person restriction yet (see "Keeping the link private").
- Two people editing the same row at the same time: the last save wins.
- Amounts are stored as decimal numbers, which is fine for a trial; for the final version use a fixed-precision money type.
- Not load-tested or security-reviewed. Review with IT before using real salary or earnings data.

## 7. Troubleshooting

- *"Could not find a header row containing 'Client Name'"*: the header text differs; see section 3.
- *Page is blank after upload*: check that month columns have real dates (Jan-26) in the header row.
- *Cannot connect to the database on AWS*: check the security group (Step 5) and the `DATABASE_URL` password.
- *Port already in use locally*: run `set PORT=5001` (Windows) or `PORT=5001 python app.py` (Mac/Linux).
#   L e a d e r s h i p - P o r t a l  
 