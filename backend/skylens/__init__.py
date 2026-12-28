"""SkyLens - flight and airport analytics.

Package layout:

* ``etl``         - extract (API client), transform (pandas), service layer, run monitoring
* ``validation``  - Pydantic schemas and rejection handling
* ``db``          - SQLite schema, upserts, queries, reference data
* ``eda``         - structured exploratory data analysis on the stored data
* ``analytics``   - airline / airport / delay / route analytics
* ``providers``   - external API clients (live status, weather)
* ``reporting``   - CSV / Excel / PDF exports
* ``web``         - Flask JSON API that serves the React front end
"""

__version__ = "3.1.0"
APP_NAME = "SkyLens"
