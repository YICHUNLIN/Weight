
import * as React from 'react';
import PropTypes from 'prop-types';
import {Table, TableHead, TableRow, TableCell, TableBody, TextField, Button, Typography} from '@mui/material';
import { PageContainer, PageHeaderToolbar } from '@toolpad/core/PageContainer';
import { getRangeRecord } from '../../action/scale';
import { useEffect } from 'react';
import { useState } from 'react';
import { GetUsers } from '../../action/auth';
import { XLSX_write_ForRangeRecordsBydate } from '../com/ExportExcel';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import ArrowDropUpIcon from '@mui/icons-material/ArrowDropUp';
import { useCctvStreams } from '../com/CctvView';
import SnapshotButton from '../com/SnapshotButton';
import { DownloadSnapshotsZip } from '../../action/cctv';

const modeMap = (m) => {
  const modes = {
    "supplementary": "補件",
    "IMPORT":"進料"
  }
  if (modes.hasOwnProperty(m)) return modes[m];
  return ""
}

const Content = ({date, data, users, showSnapshot}) => {
  const [open, setOpen] = useState(true)
  return <>
    <TableRow>
      <TableCell colSpan={showSnapshot ? 11 : 10}>
        {date}
        <Button onClick={e => setOpen(!open)}>
          {open ? <ArrowDropDownIcon/> : <ArrowDropUpIcon/>}
        </Button> 
      </TableCell>
    </TableRow>
    {
      open ? data.map((d, i) => <TableRow key={`${date}_${i}`}>
        <TableCell>{i+1} )</TableCell>
        <TableCell style={{ backgroundColor: d.inorout !== "INPORT" ? "#ff8400ff" : "#14cc76ff" }} >
          {d.inorout === "INPORT" ? "進場" : "出場"}
        </TableCell>
        <TableCell>{d.client} / {d.source_or_destination}</TableCell>
        <TableCell>{d.item} / {d.desc}</TableCell>
        <TableCell>{d.number}</TableCell>
        <TableCell>{d.empty}</TableCell>
        <TableCell>{d.car} / {d.driver}</TableCell>
        <TableCell>{ d.mode !== "supplementary" ? (new Date(d.createdAt)).toLocaleTimeString() : d.ptime}</TableCell>
        <TableCell>{ modeMap(d.mode)}</TableCell>
        <TableCell>{!users.hasOwnProperty(d.createdBy) ? "---" : users[d.createdBy].account}</TableCell>
        {showSnapshot ? <TableCell>{d.mode !== "supplementary" ? <SnapshotButton date={date} id={d.id}/> : ''}</TableCell> : null}
      </TableRow>) : ''
    }
  </>
}

function History({ pathname }) {
  const [users, setUsers] = useState({})
  const [search, setSearch] = useState(
      {
        start: new Date().toISOString().split('T')[0], 
        end: new Date().toISOString().split('T')[0],
        car: ""
      }
  )
  const [data, setData] = useState({})
  const streams = useCctvStreams()
  const [zipLoading, setZipLoading] = useState(false)
  const [zipMessage, setZipMessage] = useState('')
  useEffect(() => {
      getRangeRecord(search.start, search.end)
        .then(rr => {
            let r = rr;
            if (search.car !== "") {
              r = Object.keys(rr).reduce((map, key) => ({...map, [key]:rr[key].filter(d => d.car.includes(search.car))}), {})
            }
            setData(r)
        })
        .catch(console.log)
  }, [search])

  useEffect(() => {
    GetUsers()
      .then(us => setUsers(us.reduce((map, u) => ({...map, [u.id]:u}), {})))
      .catch(console.log)
  }, [])
  const update = (data) =>{
    setSearch({...search, ...data})
  }
  return (<PageContainer  >
      <PageHeaderToolbar>
        <TextField
            label="車號搜尋"
            value={search.car}
            onChange={e => update({car: e.target.value})}
            variant="standard"
            fullWidth/>
      </PageHeaderToolbar>
      <PageHeaderToolbar>
        <TextField
            label=""
            value={search.start}
            variant="standard"
            type='date'
            onChange={e => update({start: e.target.value})}
            fullWidth/>
        -
        <TextField
            label=""
            value={search.end}
            onChange={e => update({end: e.target.value})}
            variant="standard"
            type='date'
            fullWidth/>
      </PageHeaderToolbar>
      <PageHeaderToolbar>
        <Button onClick={e => {
          XLSX_write_ForRangeRecordsBydate(data, users)
        }}>匯出excel</Button>
        {streams.length > 0 ? <Button loading={zipLoading} disabled={zipLoading} onClick={e => {
          setZipLoading(true)
          setZipMessage('')
          DownloadSnapshotsZip(search.start, search.end, search.car)
            .then(found => setZipMessage(found ? '' : '此區間沒有照片'))
            .catch(err => {
              console.log(err)
              setZipMessage('下載照片失敗')
            })
            .finally(() => setZipLoading(false))
        }}>下載照片</Button> : null}
        {zipMessage ? <Typography color="text.secondary">{zipMessage}</Typography> : null}
      </PageHeaderToolbar>
      <Table>
          <TableHead>
              <TableRow>
                  <TableCell>序號</TableCell>
                  <TableCell>進/出</TableCell>
                  <TableCell>來源/目的地</TableCell>
                  <TableCell>貨物內容</TableCell>
                  <TableCell>總重</TableCell>
                  <TableCell>空車重</TableCell>
                  <TableCell>車輛/司機</TableCell>
                  <TableCell>事件時間</TableCell>
                  <TableCell>輸入模式</TableCell>
                  <TableCell>紀錄者</TableCell>
                  {streams.length > 0 ? <TableCell>照片</TableCell> : null}
              </TableRow>
          </TableHead>
          <TableBody>
            {
              Object.keys(data)
                .map(date => <Content 
                                key={`${date}_row_content`} 
                                date={date} 
                                users={users}
                                showSnapshot={streams.length > 0}
                                data={data[date]}/>)
            }
          </TableBody>
      </Table>
  </PageContainer>
  );
}

History.propTypes = {
  pathname: PropTypes.string.isRequired,
};

export default History;