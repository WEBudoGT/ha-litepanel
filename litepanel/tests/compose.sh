#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
export COMPOSE_PROJECT_NAME="litepanel-check-$$"
export VIEWER_ENABLED=0 DEBUG_LOGGING=1 HA_TOKEN='' HA_URL=ws://mock:8123/api/websocket
trap 'docker compose down --volumes --remove-orphans' EXIT
docker compose up --build -d
docker compose exec -T panel node --input-type=module <<'JS'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {WebSocket} from 'ws'
import {once} from 'node:events'
const base='http://127.0.0.1:8099'
for(let i=0;i<30;i++){
 try{
 const r=await fetch(base+'/api/init')
 const {csrf}=await r.json()
 const ws=new WebSocket('ws://127.0.0.1:8099/live',csrf,{origin:base})
 const [raw]=await once(ws,'message')
 ws.close()
 if(JSON.parse(raw).online)break
 }catch{}
 if(i===29)throw Error('Mock did not come online')
 await delay(500)
}
await assert.rejects(fetch('http://127.0.0.1:8080/d/test'))
console.log('Packaged editor connected to mock. Viewer disabled by default.')
JS
case "$(docker compose logs --no-color panel)" in
  *'[DEBUG] State synchronized'*) echo 'Debug logging reached the container log.' ;;
  *) echo 'Expected debug output in the container log.' >&2; exit 1 ;;
esac
