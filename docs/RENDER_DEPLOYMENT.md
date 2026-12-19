# CYCLONE-X on Render

This guide covers a public, noncommercial research demonstration. CYCLONE-X is not an operational warning service. Review [Open-Meteo terms and quotas](https://open-meteo.com/en/terms) before sharing the URL. A busy site can exhaust free upstream quotas. The API limits below do not guarantee that traffic stays within those quotas.

## 1. Create the GitHub repository

Sign in to GitHub. Select **New repository** under your personal account. Name it **cyclone-x**, set it to **Private**, and leave README, license and gitignore initialization off. Create the repository. The website will be public even with a private repository.

In Windows PowerShell run the following commands in order. This copy already has a local main branch. The directory check protects the separate repository in your home folder.

~~~powershell
Set-Location "$HOME\Desktop\cyclone-x"
if ((git rev-parse --show-toplevel) -ne ($PWD.Path.Replace('\','/'))) { throw 'Wrong Git root' }
git branch --show-current
git add -- .
git diff --cached --stat
git status --short
~~~

Check that the branch is main. Verify the checkpoint, ridge JSON, frontend public files, Dockerfile, deploy/start-render.sh and render.yaml appear. Stop if you see credentials, local environment files other than examples, or unrelated files. The checkpoint fits the [GitHub command-line limit](https://docs.github.com/en/repositories/working-with-files/managing-files/adding-a-file-to-a-repository). Use Git instead of browser upload.

~~~powershell
git commit -m "Prepare CYCLONE-X research service for Render"
$owner = Read-Host 'GitHub username'
git remote add origin "https://github.com/$owner/cyclone-x.git"
git push -u origin main
~~~

Complete the GitHub sign-in prompt if requested. Open main on GitHub and confirm render.yaml is at the top level. If Git needs a name and email, set your own repository-local git config user.name and user.email before retrying the commit. If origin already exists, check git remote -v before skipping the add command.

## 2. Deploy the Blueprint

1. Open the [Render dashboard](https://dashboard.render.com/) and choose the Hobby workspace. Select **New → Blueprint**.
2. Select GitHub. Authorize the Render GitHub App for the cyclone-x repository and click **Connect**. If the repository is missing, edit the GitHub App installation and grant access to this repository.
3. Name the Blueprint **cyclone-x**, select **main**, and keep **render.yaml** as the Blueprint path. Review the single service below. Leave custom environment fields empty.
4. Confirm **Free ($0)** before selecting **Deploy Blueprint** or **Apply**. If any charge is listed, cancel. Leave payment details unset and do not purchase extra capacity. No paid add-ons, disk or database are required.
5. Open **cyclone-x → Events** and follow the deployment logs. Expect CPU ONNX Runtime installation, npm ci, Next compilation, static export and the model registry check. Under **Logs**, check for Uvicorn startup and successful health requests. Wait for **Live**.
6. Click the HTTPS onrender.com address shown on the service. Render assigns the actual hostname. Use that same address for all paths below.

| Configuration field | Exact value |
|---|---|
| Service name | cyclone-x |
| Service type | Web Service |
| Runtime | Docker |
| Branch | main |
| Root directory | Leave blank (repository root) |
| Region | Singapore |
| Dockerfile and context | ./Dockerfile and . |
| Build command | Docker-managed. Local equivalent is <code>docker build -t cyclone-x:render .</code> |
| Start command | Leave Docker Command blank. Image CMD runs <code>sh /srv/start-render.sh</code> |
| Health check path | /health |
| Instance type | free, 512 MB, one instance |
| Environment variables | No user entries. Render supplies PORT and RENDER. Docker sets CX_ONNX=1, MALLOC_ARENA_MAX=2, CYCLONEX_PUBLIC=1, CYCLONEX_WEB_ROOT=/srv/web, OMP_NUM_THREADS=1, MKL_NUM_THREADS=1, OPENBLAS_NUM_THREADS=1, PYTHONDONTWRITEBYTECODE=1, PYTHONUNBUFFERED=1, PIP_NO_CACHE_DIR=1 and PIP_DISABLE_PIP_VERSION_CHECK=1 |
| Auto-deploy | On commit |

See [Blueprint setup](https://render.com/docs/infrastructure-as-code), [specification](https://render.com/docs/blueprint-spec), [Docker](https://render.com/docs/docker) and [pricing](https://render.com/pricing). Use one [Free web service](https://render.com/docs/free). It sleeps after 15 minutes without inbound traffic. Allow about a minute to wake it and reload the archive. The 750 monthly free hours are shared across the workspace. Bandwidth and build quotas apply. Leave billing disabled and avoid paid add-ons. This configuration suits a low-traffic demo. It cannot guarantee uptime or concurrent use.

## 3. Check the release

- Visit /health and /api/py/health. Both should return JSON with status ok. Open /api/py/providers. Check the browser network panel for requests to your HTTPS origin under /api/py/.
- Check Earth rotation, enter Explore, select Bay of Bengal and open Weather. Toggle satellite and wind. No active storms can be a valid response.
- Open historical replay and select Remal if available. Play the timeline, select a point below 34 kt for eligible genesis analysis and inspect the 24 and 48 hour forecasts. Export the report. The rolling archive can change which storms are available.
- Open /lab/ and load Invest 96E. Expect a research estimate around 33.4 kt. Cloudie estimates intensity on eligible centred infrared crops. The morphology gate does not validate cyclone presence or locate a centre. Check /credits.html and repeat navigation on mobile.
- Monitor **Metrics** for memory, CPU and bandwidth. Check **Logs** for 429 or upstream errors. No Render deployment was performed during local verification.

## 4. Release details

Node 22 builds Next.js 16.5.2 and React 19.3.1 using the lockfile, npm ci and npm run build. The [static export](https://nextjs.org/docs/app/guides/static-exports) uses CYCLONEX_EXPORT=1 and NEXT_TELEMETRY_DISABLED=1. Next config derives NEXT_PUBLIC_EXTRA_SAMPLES=0 for production. All NEXT_PUBLIC values are visible to users. Never put secrets there. BACKEND_URL is a build-time rewrite for local Next only. The deployed browser uses relative paths. Render terminates HTTPS. One non-root Python 3.12 Uvicorn worker binds 0.0.0.0 on PORT, default 10000. No extra CORS origins are enabled. Keep the default provider settings. Use Render Environment for future server-only secrets.

Local test with Docker limited to 0.1 CPU and 512 MiB, swap disabled. Health responded after 11.56 seconds. The cold archive request took 22.68 seconds. Two real Invest 96E requests took 21.62 and 14.56 seconds and both returned 33.4 kt. Actual Render performance can vary.

The original PyTorch configuration exceeded 512 MB. The free image uses ONNX Runtime 1.23.2 on CPU and the original trained linear heads in NumPy. The 16 dropout samples remain stochastic. No training or quantization was used. Keep encoder.onnx, encoder.npz and encoder.json under backend/data/models/cloudie in Git. The original checkpoint stays available for local PyTorch and is excluded from the container. To reproduce the conversion in the original backend environment install onnx==1.18.0 and onnxruntime==1.23.2 and run python scripts/export_free.py from backend. The export compares three encoder outputs with PyTorch.

The image includes the CYCLONE-X ridge coefficients and the converted Cloudie encoder (44,696,373 bytes). The [Cloudie publisher revision](https://huggingface.co/Anlea/cloudie-weights/tree/b6029f1941d7f2b5f154d0d217bac08fdb36d534) declares MIT. The NASA ResNet-18 checkpoint matches SHA-256 9fe278abde42239656706ca75c65e1a17ab9af2f729066f5a0a00316e8114bec. Keep the [MIT notice](https://github.com/AnleaMJ/cloudie/blob/main/LICENSE). Only load this trusted file. Never accept uploaded model weights.

Keep frontend/public/credits.html and the license notices with the export. Sources include [NASA imagery](https://www.nasa.gov/nasa-brand-center/images-and-media/), Three.js and three-globe examples, [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/), [NRL](https://www.nrl.navy.mil/News-Media/Images/), GDACS, NASA GIBS and [NOAA IBTrACS](https://www.ncei.noaa.gov/products/international-best-track-archive). The original optional Talas and Himawari examples remain local because redistribution rights were unclear.

The archive downloads on demand into /srv/data/cache, about 12 MB plus a temporary replacement during refresh. The service rechecks after 24 hours and retries failures after five minutes. Existing stale data can be used when available. Render storage is ephemeral. A replacement instance downloads fresh data on first use. Health checks never wait for the archive. Weather, imagery and alert caches are transient.

## 5. Troubleshooting and changes

- **Build fails** — Check the first error in Events. Confirm the repository root and model files. A missing checkpoint or Git LFS pointer requires the actual verified binary. Retry network failures with Manual Deploy. Use Clear build cache and deploy if a stale layer persists.
- **Health fails** — Clear Docker Command and PORT overrides. Use /health. Check the shell file has LF endings. Do not run npm start on this image.
- **Missing weather or history** — Inspect /api/py/health and Logs. Upstream 429 or 502 responses can be temporary. Check NOAA access and retry after the cooldown. No disk or API key is required.
- **Upload rejected** — Use a centred greyscale PNG or JPEG up to 8 MiB and 2 million pixels, 64–4096 pixels on each axis. One upload runs at a time. The service allows six uploads and 180 API requests per rolling minute across all users, with 12 API requests in flight. Retry 429 after 60 seconds. History reads have a 180-second server deadline. Other API reads have an 85-second deadline. The browser allows four minutes for image analysis. Upload receive waits are limited to 15 seconds each.
- **Memory restart** — Confirm one worker and CX_ONNX=1. Check Metrics. Wait for history to finish before submitting a single image. Avoid concurrent requests. Do not upgrade if your budget is zero.
- **Future updates** — From the same project directory run the commands below after reviewing changes. Render deploys pushes to main. Watch the Blueprint sync for configuration changes. Use Manual Deploy → Deploy latest commit if automatic deploys are paused.

~~~powershell
git add -- .
git diff --cached --stat
git commit -m "Update CYCLONE-X"
git push origin main
~~~
