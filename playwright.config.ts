import {defineConfig} from '@playwright/test';
export default defineConfig({
 testDir:'./tests/e2e',fullyParallel:false,workers:1,retries:0,timeout:90000,
 expect:{timeout:15000},reporter:'list',
 use:{browserName:'chromium',headless:true,baseURL:'http://127.0.0.1:4318',viewport:{width:1440,height:900},trace:'retain-on-failure',screenshot:'only-on-failure'}
});
