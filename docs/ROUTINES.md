# Routines

Ask Core to propose a routine, or POST a document to /v1/routines as in the
[API guide](API.md). The following example uses the fictional demo entities.
The switch turning on should turn on the study light only when the light is off.

~~~json
{
  "name": "Desk lighting",
  "description": "Set a warm light when the desk switch turns on.",
  "schedule": {"kind":"state","entity_id":"switch.desk","from":"off","to":"on"},
  "conditions": [{"entity_id":"light.study","state":"off"}],
  "actions": [
    {"entity_id":"light.study","service":"light.turn_on","data":{"brightness_pct":30,"color_temp_kelvin":2700}}
  ]
}
~~~

## Choose one schedule

| Example | Behavior |
| --- | --- |
| {"kind":"manual"} | Run only on request. This is the default. |
| {"kind":"every","minutes":15} | Run at intervals of 1 to 1,440 whole minutes anchored to owner approval or resumption. The first run is one interval later. |
| {"kind":"daily","time":"18:30","timezone":"UTC"} | Run in that local minute using a 24-hour clock. |
| {"kind":"daily","at":["07:30","17:00"],"days":["mon","fri"],"timezone":"America/New_York"} | Choose up to 24 local times. Either daily form accepts an optional weekday list using mon through sun. All days apply by default. |
| {"kind":"state","entity_id":"switch.desk","to":"on"} | React to observed changes. Optional from and to filters compare exact state strings. Omit both for any change between known states. |

A daily time skipped by a daylight saving change does not run. A repeated
wall-clock minute runs once. For a simple dusk trigger, a household exposing
the Home Assistant sun.sun entity can watch it enter below_horizon. Core
does not calculate solar offsets.

The scheduler checks roughly every 15 seconds. A state trigger needs two
successful observations. The first reading after startup, resumption or
interrupted polling establishes a baseline. Fast transitions between polls
can be missed. A changed reading is checked again before execution.
This mechanism is unsuitable for safety-critical actions.

## Test, review and run

1. Allow every trigger, condition and action entity in Home Assistant settings.
   Conditions are optional. Supply at most 12 distinct entities, each with a
   required state. All comparisons are exact and case-sensitive.
2. POST an empty JSON object to /v1/routines/{id}/test. The dry run checks
   availability, supported services and the proposed action data. It has
   no physical effects. A valid plan can have test.conditions_met set to
   false when the household is currently in a different state.
3. Inspect the complete returned schedule, conditions and actions. Only
   the owner can POST the matching revision and digest to
   /v1/routines/{id}/approve. Editing produces a new draft requiring a new
   test and approval. Existing single-time and manual revisions retain their
   prior approval and execution history on upgrade.
4. Wait for the trigger or POST an empty JSON object to /v1/routines/{id}/run.
   An explicit run bypasses the trigger timing. All conditions still apply.
   Core checks conditions before the sequence and permissions before each
   step. Unmet conditions produce a skipped run with no actions. Missing
   permissions, unknown or unavailable required states prevent execution.
5. Inspect /v1/routines/{id} for recent runs. An owner can pause a routine
   with /pause and resume an unchanged tested revision through /approve.

## Execution limits

One routine can have only one active run. It has at most 12 ordered actions
and a two-minute execution deadline. A trigger slot is claimed in SQLite
before acting, including when conditions lead to a skip. Core does not replay
a backlog of missed slots. It checks the current due minute on startup.
Three scheduled failures without a successful scheduled run pause the
routine. Check permissions, device state and run details before resuming.

An interrupted or failed run can have partial physical effects. Core cannot
undo a completed device action or reliably determine whether a disconnected
device acted. It never retries the same scheduled slot automatically.
Plans contain only structured data. There is no code execution or automatic
import of executable scripts.
