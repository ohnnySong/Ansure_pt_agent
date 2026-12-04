import test from 'node:test';
import assert from 'node:assert/strict';
import { addTaskEvent, createTask, deleteReport, deleteTask, getReport, getTask, saveReport, taskEvents, updateTask } from '../src/db.js';
import type { ResearchPlan } from '@research/shared';
import { cancelResearch } from '../src/research.js';

const plan:ResearchPlan={objective:'删除测试',markets:['CN'],steps:['验证'],outline:['结果'],output:'简报'};
const reportInput=()=>({agentId:'ct' as const,title:'删除测试报告',question:'删除测试',status:'needs_review' as const,asOf:'2026-12-02',content:{executiveSummary:[{text:'测试',evidenceIds:[]}],sections:[],gaps:[]},sourceIds:[]});

test('report deletion clears dependent task report links without deleting the task',()=>{const report=saveReport(reportInput());const task=createTask('ct','删除测试',['CN'],plan);updateTask(task.id,'complete',report.id);assert.equal(getTask(task.id)?.reportId,report.id);assert.equal(deleteReport(report.id),true);assert.equal(getReport(report.id),undefined);assert.ok(getTask(task.id));assert.equal(getTask(task.id)?.reportId,undefined);assert.equal(deleteReport(report.id),false);deleteTask(task.id);});
test('task deletion removes its event history but leaves reports alone',()=>{const report=saveReport(reportInput());const task=createTask('ct','删除任务测试',['CN'],plan);addTaskEvent(task.id,'phase','测试事件');assert.equal(taskEvents(task.id).length,1);assert.equal(deleteTask(task.id),true);assert.equal(getTask(task.id),undefined);assert.equal(taskEvents(task.id).length,0);assert.ok(getReport(report.id));deleteReport(report.id);});
test('running tasks cannot be deleted',()=>{const task=createTask('ct','运行中删除测试',['CN'],plan);updateTask(task.id,'running');assert.throws(()=>deleteTask(task.id),/执行中的任务不能删除/);updateTask(task.id,'failed');assert.equal(deleteTask(task.id),true);});

test('running sessions can be cancelled and then deleted',async()=>{const task=createTask('ct','取消执行测试',['CN'],plan);updateTask(task.id,'running');await cancelResearch(task.id);assert.equal(getTask(task.id)?.status,'failed');assert.match(getTask(task.id)?.error||'',/取消/);assert.equal(deleteTask(task.id),true);assert.equal(getTask(task.id),undefined);});
