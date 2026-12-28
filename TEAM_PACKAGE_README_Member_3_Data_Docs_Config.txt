SKYLENS TEAM PACKAGE — Member 3 Data Docs Config
================================================

RESPONSIBILITY
Supporting assets and project integration: datasets, SQLite database, documentation, generated outputs, root README, environment templates, and root configuration.

IMPORTANT INTEGRATION RULES
- This is an ownership package, not a standalone runnable copy of the entire application.
- Keep the assigned folders and their internal structure intact.
- Do not move files across ownership boundaries without coordinating with the other members.
- Integrate all three members' folders under one common SkyLens/ project root before running the complete application.
- Use the root README.md and .env.example from Member 3 for setup guidance.
- Backend and frontend communicate through the API; coordinate API contract changes before merging.

FILE OWNERSHIP
- Assigned original files: 37
- Original files in this package are owned by this member only.
- Do not delete or rename shared-path files without informing the team.

SECURITY
- The original .env contained an API credential. Its value has been replaced with a placeholder in this package.
- Never commit or share real API keys. Add your own key locally to .env.
