# «دليل فلسطين» data scripts

One-off import tools for the directory database (Supabase table `places`).

- `run_osm.sh` → `extract_all.py`, `build.py`, `osm_new.py`: OpenStreetMap places inside the State of Palestine's governorates (ODbL, attribution shown in the app), each with its governorate and nearest town or village; skips places already stored.
- `yellowpages_scrape.py`, `yellowpages_merge.py`, `stage.py`: Yellow Pages Palestine listings, imported with the permission of yellowpages.com.ps.

Rows are staged in the temporary table `places_import` and merged with SQL; the table and its insert policy are dropped afterwards.
