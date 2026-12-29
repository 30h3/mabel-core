# Third-party notices

The [PolyForm Noncommercial License 1.0.0](LICENSE) covers first-party Mabel
Core material. Other software, license texts, model weights, data and services
retain their own terms. This source candidate contains no vendored runtime
libraries, model weights, recordings, third-party fonts, icons or browser
frameworks. The demo uses fictional data and a deterministic test provider.

## Source distribution

The license text is the [official plain-text download](https://polyformproject.org/licenses/noncommercial/1.0.0.txt)
from the PolyForm Project. See the project's
[permission for license texts](https://github.com/polyformproject/polyform-licenses/blob/1.0.0/LICENSE.md).
The package identifier is [PolyForm-Noncommercial-1.0.0](https://spdx.org/licenses/PolyForm-Noncommercial-1.0.0.html).

| External component | Relationship and upstream terms |
| --- | --- |
| Node.js 24 or later | Separately installed runtime. Core uses built-in modules with no npm runtime dependencies. [Node.js license and bundled notices](https://github.com/nodejs/node/blob/v24.x/LICENSE) include MIT and other terms. The built-in SQLite module uses [SQLite](https://www.sqlite.org/copyright.html), released into the public domain by its authors. |
| Home Assistant | Optional host and HTTP service. The supplied connector uses the host's [Home Assistant](https://github.com/home-assistant/core/blob/dev/LICENSE.md) and [aiohttp](https://github.com/aio-libs/aiohttp/blob/master/LICENSE.txt) packages (Apache-2.0), and [probatio](https://github.com/frenck/probatio) (MIT) or [voluptuous](https://github.com/alecthomas/voluptuous/blob/master/COPYING) (BSD-3-Clause) for forms. None is packaged here. See the [connector notice](integrations/home_assistant/custom_components/mabel_core/NOTICE.md). |
| Browser checks | Optional [Playwright](https://github.com/microsoft/playwright/blob/main/LICENSE) (Apache-2.0) and browser binaries are installed separately. Browser binaries carry their own notices. |
| Model, transcription and speech providers | Operators choose endpoints and obtain models, voices and service access independently. Check the specific model, dataset, voice, provider and output terms for your use and any redistribution. API compatibility conveys no rights to these materials. |

## Building containers

The Dockerfile references the [official Node image](https://hub.docker.com/_/node)
based on Debian Bookworm. A local build includes additional software absent
from this source distribution. The application license label describes Core.
The image also contains Node, package managers and operating system packages,
including software under GPL and LGPL terms. Preserve their license and
copyright records. Check the exact architecture and image digest you use.

In the tested base, inspect `/usr/local/LICENSE`, the notices under
`/usr/local/lib/node_modules` and `/opt`, and Debian's
[`/usr/share/doc/<package>/copyright` and `/usr/share/common-licenses`](https://www.debian.org/doc/debian-policy/ch-docs.html).
Before redistributing a built image or appliance, inventory its actual contents,
preserve the applicable notices and fulfill any corresponding source, relinking,
installation information or other obligations that apply to those versions.
This file alone cannot satisfy every binary distribution obligation.
