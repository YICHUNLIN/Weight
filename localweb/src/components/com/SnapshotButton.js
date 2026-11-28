import * as React from 'react';
import { useEffect, useState } from 'react';
import { Box, Dialog, DialogContent, DialogTitle, IconButton, Tooltip, Typography } from '@mui/material';
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera';
import { GetSnapshots, GetSnapshotObjectURL } from '../../action/cctv';

const SnapshotDialog = ({ date, id, onClose }) => {
  // null 表示載入中
  const [images, setImages] = useState(null);

  useEffect(() => {
    let closed = false;
    let urls = [];
    GetSnapshots(date, id)
      .then(names => Promise.all(names.map(name =>
        GetSnapshotObjectURL(date, id, name).then(url => ({ name, url }))
      )))
      .then(list => {
        urls = list.map(i => i.url);
        if (closed) return urls.forEach(u => URL.revokeObjectURL(u));
        setImages(list);
      })
      .catch(err => {
        console.log(err);
        if (!closed) setImages([]);
      });
    return () => {
      closed = true;
      urls.forEach(u => URL.revokeObjectURL(u));
    };
  }, [date, id]);

  return (
    <Dialog open fullWidth maxWidth="lg" onClose={onClose}>
      <DialogTitle>過磅照片</DialogTitle>
      <DialogContent>
        {images === null ? <Typography>載入中…</Typography> : null}
        {images !== null && images.length === 0 ? <Typography>沒有照片</Typography> : null}
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          {(images || []).map(i => (
            <Box
              key={`snapshot_${i.name}`}
              component="img"
              src={i.url}
              alt={i.name}
              sx={{ flex: '1 1 320px', minWidth: 0, maxWidth: '100%' }}
            />
          ))}
        </Box>
      </DialogContent>
    </Dialog>
  );
};

/**
 * 查看一筆過磅紀錄存檔時的 CCTV 截圖。
 * @param date 紀錄所在日期 YYYY-MM-DD(資料夾名稱,不是由 createdAt 換算的當地日期)
 */
export default function SnapshotButton({ date, id }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Tooltip title="照片">
        <IconButton size="small" onClick={() => setOpen(true)}>
          <PhotoCameraIcon />
        </IconButton>
      </Tooltip>
      {open ? <SnapshotDialog date={date} id={id} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
