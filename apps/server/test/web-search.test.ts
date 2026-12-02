import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBingResults } from '../src/web-search.js';

test('Bing results preserve titles, snippets, regions and safe HTTPS URLs',()=>{const html=`<div id="b_results"><li class="b_algo"><h2><a href="https://www.ema.europa.eu/spravato">Spravato EPAR</a></h2><div class="b_caption"><p>EMA assessment summary.</p></div></li><li class="b_algo"><h2><a href="https://www.ema.europa.eu/spravato">Duplicate</a></h2></li><li class="b_algo"><h2><a href="http://example.com/report">Insecure</a></h2></li><li class="b_algo"><h2><a href="https://127.0.0.1/private">Private</a></h2></li></div>`;const results=parseBingResults(html,'EU');assert.deepEqual(results,[{title:'Spravato EPAR',url:'https://www.ema.europa.eu/spravato',snippet:'EMA assessment summary.',market:'EU'}]);});
test('empty Bing pages return no results instead of synthetic content',()=>{assert.deepEqual(parseBingResults('<html></html>','CN'),[]);});
