import http from 'k6/http';
import { check, sleep } from 'k6';

const url = __ENV.BASE_URL.replace(/\/$/, '') + '/api/v1/projects';
const params = {
  headers: { Authorization: 'Bearer ' + __ENV.API_TOKEN },
  redirects: 0,
  timeout: '5s',
  responseCallback: http.expectedStatuses(200),
};

export const options = {
  vus: 2,
  duration: '15s',
  thresholds: {
    http_req_duration: ['p(95)<500'],
    http_req_failed: ['rate<0.01'],
    checks: ['rate==1'],
  },
};

export default function () {
  const response = http.get(url, params);
  let projects;
  if (response.status === 200) {
    try {
      projects = response.json();
    } catch {
      // A proxy can return an HTML page with status 200.
    }
  }
  check(projects, { 'received a project list': Array.isArray });
  sleep(1);
}
