# Exercise Transcript Collection Handoff (Phase 1)

**Date:** 2026-12-05  
**Scope:** Transcript sourcing & rights-verification handoff ONLY. No app code, no coaching scripts, and no Phase 2 synthesis until verified transcripts exist.

## Exact Counts & Gaps

| Exercise | Confirmed Reuse-Eligible (`urls.txt`) | Vetted Clinical Candidates (`candidates-permission-needed.json`) | Shortfall / Gap Notes |
| :--- | :---: | :---: | :--- |
| **Standing mini-squat** | **0** / 10 | **8** exact + **2** federal multi-exercise (VA Gerofit) | YouTube license field (`CC BY` vs. Standard) could not be read from this server IP due to YouTube's anti-bot gate on `yt-dlp`. NHS Trust pages with verbatim transcripts (`cuh.nhs.uk`, `leedsth.nhs.uk`) carry restrictive Trust copyright. |
| **Standing side arm raise** *(shoulder abduction, not forward raise)* | **0** / 10 | **5** exact *(1 is dowel-assisted AAROM)* | Harder to find freestanding clinician-narrated standing abduction (many clinical videos show seated, lying, or forward flexion). Excluded forward raises and overhead presses. |
| **Standing hip adduction / extension** *(split explicitly)* | **0** / 10 | **11** total (**3** standing hip adduction, **8** standing hip extension, **0** combined) | **Ambiguity flagged:** Hip adduction (inward across midline) and hip extension (backward) are distinct movements; no clinician video found covering both together, and hip **abduction** was never substituted. NIA `B54sRn3f8S0` (Back Leg Raise) is federal-hosted but NIA's policy warns videos may contain mixed copyrighted material. |
| **Total** | **0** / 30 | **26** oEmbed-verified clinical URLs | All 26 URLs are live and verified for exact title & channel via YouTube's public `oembed` endpoint. None are committed as full text here. |

## Why `urls.txt` Currently Has 0 Entries (No Padding, No Blanket PD Assumption)

1. **YouTube anti-bot gate on server IP:** `yt-dlp` from this VM receives `"Sign in to confirm you're not a bot"`, so individual YouTube `license` fields and caption tracks cannot be checked remotely without bypassing the gate (forbidden).
2. **Government-hosted media caveat verified directly:**
   - **NIA (`https://www.nia.nih.gov/about/policies`):** Explicitly states website text is public domain, **but** *"NIA-produced videos may also contain a mix of copyrighted and copyright-free material. For information about the use of specific graphics and videos, please contact us."*
   - **VA (`https://department.va.gov/copyright-policy/`):** Government-produced VA materials are public domain (17 U.S.C. § 105), **but** VA notes it may hold assigned copyrights, and *Live Whole Health* episodes use external contractors (excluded from `urls.txt`). VA Gerofit (`hu4dLyL4FnE`, `GpiELBm8BjM`) needs local confirmation of employee-only authorship and exact exercise timestamps.
3. **First-party NHS pages checked:** `www.nhs.uk` is Open Government Licence v3.0 but has written guides rather than YouTube transcripts for these 3 exercises; `nhsinform.scot` returned `403 Forbidden`; NHS Trusts with verbatim YouTube transcripts (`cuh.nhs.uk`, `leedsth.nhs.uk`, `nth.nhs.uk`) carry Trust copyright without an OGL v3.0 grant.

## Local Owner Commands (Zero URL Sourcing Required)

Run these from a residential machine inside `docs/research/exercise-transcripts/`:

### Step 1: Audit `license`, caption availability, and spoken-instruction descriptions (no full text downloaded yet)
```bash
yt-dlp --skip-download --print "%(id)s | %(license)s | %(subtitles.:.ext)s | %(automatic_captions.en.0.ext)s | %(channel)s | %(title)s" -a candidates-urls.txt
```

### Step 2: Download timed English captions ONLY for confirmed Creative Commons (`CC BY`) or explicitly cleared federal-employee videos
Add any confirmed reuse-eligible URLs from Step 1 into `urls.txt`, then run:
```bash
mkdir -p raw
yt-dlp --skip-download --write-subs --write-auto-subs --sub-lang en --sub-format vtt --write-info-json -o "raw/%(id)s.%(ext)s" -a urls.txt
```

### Step 3: Optional — Find additional Creative Commons (`CC BY`) PT videos locally
YouTube's Creative Commons filter (`sp=EgIwAQ%253D%253D`) works reliably from a residential IP via `yt-dlp` metadata-only search:
```bash
yt-dlp --flat-playlist --print "%(id)s | %(channel)s | %(title)s" "https://www.youtube.com/results?search_query=standing+mini+squat+physical+therapy&sp=EgIwAQ%253D%253D"
yt-dlp --flat-playlist --print "%(id)s | %(channel)s | %(title)s" "https://www.youtube.com/results?search_query=standing+shoulder+abduction+physical+therapy&sp=EgIwAQ%253D%253D"
yt-dlp --flat-playlist --print "%(id)s | %(channel)s | %(title)s" "https://www.youtube.com/results?search_query=standing+hip+extension+physical+therapy&sp=EgIwAQ%253D%253D"
yt-dlp --flat-playlist --print "%(id)s | %(channel)s | %(title)s" "https://www.youtube.com/results?search_query=standing+hip+adduction+physical+therapy&sp=EgIwAQ%253D%253D"
```

Once verified `.vtt` + `.info.json` files are committed or dropped into the job folder, Phase 1 can be finalized and Phase 2 (deterministic cue-to-landmark analysis) can begin on a fresh branch.
